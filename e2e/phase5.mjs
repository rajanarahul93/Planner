// Browser checks for settings and backup, in throwaway Chrome profiles (never your own data):
//  welcome and not-found pages; settings apply; export from one profile, import into an empty one
//  (preview, confirm, photos come back, undo); a damaged file is refused and changes nothing.
// Run: node --experimental-websocket e2e/phase5.mjs  (starts Vite itself; set CHROME=/path/to/chrome if needed)
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const dir = mkdtempSync(join(tmpdir(), 'hb-e2e5-'))

const server = await createServer({ server: { port: 0, strictPort: false }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0]
const port = 9400 + Math.floor(Math.random() * 400)
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${join(dir, 'profile')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' })
const port2 = port + 401
const chrome2 = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port2}`, `--user-data-dir=${join(dir, 'empty-profile')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' })

/** One tab, driven over CDP. */
async function tab(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r))
  let id = 0
  const wait = new Map()
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); wait.delete(m.id) })
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
  const js = async (expression) => {
    const r = (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'page error')
    return r.result.value
  }
  const until = async (expr, what, ms = 5000) => {
    for (let t = 0; t < ms; t += 100) { if (await js(expr)) return; await sleep(100) }
    throw new Error(`timed out waiting for ${what}`)
  }
  // React-controlled inputs need the native setter plus an input event
  const fill = (sel, v) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('input', { bubbles: true })); return 1 })()`)
  // a fresh profile is welcomed with a name prompt once: say "Not now"
  let welcomed = false
  const go = async (path) => {
    await send('Page.enable'); await send('Page.navigate', { url: base + path }); await until(`document.readyState === 'complete' && !!document.querySelector('main h1, main section')`, `${path} to load`, 10000)
    if (!welcomed) { welcomed = true; await js(`new Promise((r) => { const t0 = Date.now(); const f = () => { const x = [...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent === 'Not now'); if (x) { x.click(); r(1) } else if (Date.now() - t0 > 2500) r(0); else setTimeout(f, 50) }; f() })`) }
  }
  const upload = async (sel, file) => {
    const { root } = (await send('DOM.getDocument')).result
    const { nodeId } = (await send('DOM.querySelector', { nodeId: root.nodeId, selector: sel })).result
    await send('DOM.setFileInputFiles', { nodeId, files: [file] })
  }
  return { js, until, fill, go, upload, send, close: () => ws.close() }
}

let failed = false
const check = async (name, fn) => {
  try { await fn(); console.log(`ok  ${name}`) } catch (e) { failed = true; console.log(`FAIL ${name}: ${e.message}`) }
}
const firstPage = async (p) => {
  for (let i = 0; i < 60; i++) {
    await sleep(250)
    try { const t = (await (await fetch(`http://127.0.0.1:${p}/json`)).json()).find((x) => x.type === 'page'); if (t) return t } catch {}
  }
  throw new Error('Chrome did not start')
}
const rows = (t, store) => t.js(`new Promise((res) => { indexedDB.open('hearthbloom').onsuccess = (e) => { const q = e.target.result.transaction('${store}').objectStore('${store}').getAll(); q.onsuccess = () => res(q.result) } })`)
const click = (t, text) => t.js(`(() => { const b = [...document.querySelectorAll('button, a')].find((x) => x.textContent.trim() === ${JSON.stringify(text)}); if (!b) throw new Error('no button: ' + ${JSON.stringify(text)}); b.click(); return 1 })()`)

try {
  const a = await tab(await firstPage(port))
  await a.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })

  await check('a new visitor gets a plain greeting and is asked their name once; unknown pages say so', async () => {
    await a.send('Page.enable'); await a.send('Page.navigate', { url: base + 'app' })
    await a.until(`!!document.querySelector('dialog[open] #your-name')`, 'the welcome')
    assert.match(await a.js(`document.querySelector('main h1').textContent`), /^Good (morning|afternoon|evening)$/)
    await a.js(`document.getElementById('your-name').focus(), 1`); await a.send('Input.insertText', { text: 'Asha' })
    await click(a, 'Save')
    await a.until(`document.querySelector('main h1').textContent.endsWith(', Asha')`, 'the name in the greeting')
    await a.go('app'); await sleep(600)
    assert.equal(await a.js(`!!document.querySelector('dialog[open]')`), false)
    for (const u of ['app/settingz', 'nowhere/at/all']) {
      await a.send('Page.navigate', { url: base + u })
      await a.until(`document.querySelector('h1')?.textContent === 'Page not found'`, `not found for /${u}`)
      assert.ok(await a.js(`!![...document.querySelectorAll('a')].find((x) => x.textContent === 'Go to Today' && x.getAttribute('href') === '/app')`))
    }
  })

  await check('settings: name and time of day apply; reduce motion stills the loops', async () => {
    await a.go('app/settings')
    await a.fill('#settings-name', 'Asha R')
    await click(a, 'Save')
    await a.js(`[...document.querySelectorAll('label')].find((x) => x.textContent === 'Night').click(), 1`)
    await a.js(`[...document.querySelectorAll('label')].find((x) => x.textContent === 'Reduce motion').click(), 1`)
    await a.until(`document.documentElement.dataset.motion === 'reduce'`, 'reduce motion on')
    await a.go('app')
    await a.until(`document.querySelector('main h1').textContent.endsWith(', Asha R')`, 'new name on Today')
    assert.equal(await a.js(`document.querySelector('[aria-label="Night"]').getAttribute('aria-pressed')`), 'true')
    assert.equal(await a.js(`getComputedStyle(document.querySelector('.loop')).animationName`), 'none')
    await a.go('app/settings')
    await a.js(`[...document.querySelectorAll('label')].find((x) => x.textContent === 'Follow my device').click(), 1`)
    await a.until(`document.documentElement.dataset.motion === 'system'`, 'reduce motion off')
  })

  let file
  await check('export saves one file with everything, photo included, and shows when you last backed up', async () => {
    // some life on the device: a note, a logged habit, a polaroid with a photo
    await a.js(`(async () => {
      const png = await (await fetch('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFklEQVR4nGP4z8DwHwyBBEgGAzBDAQC8XQr4P5CbTAAAAABJRU5ErkJggg==')).blob()
      await new Promise((res) => indexedDB.open('hearthbloom').onsuccess = (e) => { const t = e.target.result.transaction(['notes', 'photos', 'vision'], 'readwrite')
        t.objectStore('notes').put({ id: 'n1', text: 'Call the plumber', pinned: false, at: 1, updated: 1 })
        t.objectStore('photos').put({ id: 'p1', blob: png, w: 2, h: 2 })
        t.objectStore('vision').put({ id: 'v1', title: 'Lisbon', step: 'Book flights', progress: 30, art: 'sunset', photoId: 'p1', order: 0, x: 0.3, y: 0.3, at: 1 })
        t.oncomplete = res })
      return 1 })()`)
    await a.go('app/settings')
    assert.match(await a.js(`document.querySelector('[data-testid=last-backup]').textContent`), /Not backed up yet/)
    await a.send('Page.setDownloadBehavior', { behavior: 'deny' })
    await a.js(`(() => { const o = URL.createObjectURL; URL.createObjectURL = (b) => { window.__backup = b; return o(b) }; return 1 })()`)
    await click(a, 'Export my data')
    await a.until(`!!window.__backup`, 'the backup file')
    const text = await a.js(`window.__backup.text()`)
    const b = JSON.parse(text)
    assert.equal(b.app, 'hearthbloom')
    assert.equal(b.settings.name, 'Asha R')
    assert.equal(b.tables.notes[0].text, 'Call the plumber')
    assert.equal(b.tables.photos[0].type, 'image/png')
    assert.ok(b.tables.photos[0].data.length > 20)
    assert.ok(b.tables.habits.length >= 5)
    await a.until(`/Last backed up today/.test(document.querySelector('[data-testid=last-backup]').textContent)`, 'last backed up')
    file = join(dir, 'backup.json')
    writeFileSync(file, text)
    writeFileSync(join(dir, 'damaged.json'), text.slice(0, Math.floor(text.length * 0.6)))
  })

  const b = await tab(await firstPage(port2))
  await b.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
  await check('a damaged file is refused in plain words and changes nothing', async () => {
    await b.go('app/settings')
    const before = JSON.stringify(await rows(b, 'habits'))
    await b.upload('#import-file', join(dir, 'damaged.json'))
    await b.until(`!!document.querySelector('[role=alert]')`, 'the problem')
    assert.match(await b.js(`document.querySelector('[role=alert]').textContent`), /damaged or cut short/)
    assert.equal(await b.js(`!!document.querySelector('dialog[open]')`), false)
    assert.equal(JSON.stringify(await rows(b, 'habits')), before)
  })

  await check('import into an empty profile: shows what is in it, asks first, replaces everything, and can be undone', async () => {
    const starter = (await rows(b, 'habits')).map((h) => h.id).sort()
    await b.upload('#import-file', file)
    await b.until(`!!document.querySelector('dialog[open] [aria-label="What\\'s in the backup"]')`, 'the preview')
    const list = await b.js(`document.querySelector('dialog[open] [aria-label="What\\'s in the backup"]').textContent`)
    assert.match(list, /1 note/); assert.match(list, /1 photo/); assert.match(list, /1 polaroid/)
    assert.match(await b.js(`document.querySelector('dialog[open]').textContent`), /for Asha R/)
    assert.equal((await rows(b, 'notes')).length, 0) // nothing changes until you say so
    await click(b, 'Replace my data')
    await b.until(`document.querySelector('div.fixed[aria-live]')?.textContent.includes('Restored your backup')`, 'restored toast')
    await sleep(300)
    assert.deepEqual((await rows(b, 'notes')).map((n) => n.text), ['Call the plumber'])
    const photo = (await rows(b, 'photos'))[0]
    assert.equal(photo.id, 'p1')
    assert.equal(await b.js(`new Promise((res) => indexedDB.open('hearthbloom').onsuccess = (e) => e.target.result.transaction('photos').objectStore('photos').get('p1').onsuccess = (r) => res(r.target.result.blob.size))`) > 50, true)
    const restored = (await rows(b, 'habits')).map((h) => h.id).sort()
    assert.notDeepEqual(restored, starter) // the backup's habits, not starters added on top
    assert.equal(restored.length, (await rows(a, 'habits')).length)
    await b.go('app/vision')
    await b.until(`!![...document.querySelectorAll('img')].find((i) => i.complete && i.naturalWidth === 2)`, 'the photo shows on the board')
    await b.go('app')
    assert.match(await b.js(`document.querySelector('main h1').textContent`), /, Asha R$/)
    await b.go('app/settings')
    await b.upload('#import-file', file)
    await b.until(`!!document.querySelector('dialog[open]')`, 'the preview again')
    await click(b, 'Cancel')
    await b.until(`!document.querySelector('dialog[open]')`, 'closed')
    assert.equal((await rows(b, 'notes')).length, 1)
  })

  await check('undo after an import brings back what was there before', async () => {
    const c = await tab(await firstPage(port2))
    await c.go('app/settings')
    const starter = (await rows(c, 'habits')).map((h) => h.name).sort()
    await c.js(`new Promise((res) => indexedDB.open('hearthbloom').onsuccess = (e) => { const t = e.target.result.transaction('notes', 'readwrite'); t.objectStore('notes').put({ id: 'mine', text: 'Only on this device', pinned: false, at: 2, updated: 2 }); t.oncomplete = res })`)
    await c.go('app/settings')
    const before = (await rows(c, 'notes')).map((n) => n.text).sort()
    await c.upload('#import-file', file)
    await c.until(`!!document.querySelector('dialog[open]')`, 'the preview')
    await click(c, 'Replace my data')
    await c.until(`document.querySelector('div.fixed[aria-live]')?.textContent.includes('Restored your backup')`, 'restored toast')
    await sleep(300)
    assert.deepEqual((await rows(c, 'notes')).map((n) => n.text), ['Call the plumber'])
    await c.js(`[...document.querySelectorAll('div.fixed[aria-live] button')].find((x) => /Undo/.test(x.textContent)).click(), 1`)
    await c.until(`document.querySelector('div.fixed[aria-live]')?.textContent.includes('Undid')`, 'undo toast')
    await sleep(300)
    assert.deepEqual((await rows(c, 'notes')).map((n) => n.text).sort(), before)
    assert.ok(before.includes('Only on this device'))
    assert.deepEqual((await rows(c, 'habits')).map((h) => h.name).sort(), starter)
    c.close()
  })
} finally {
  chrome.kill()
  chrome2.kill()
  await server.close()
}
if (failed) process.exit(1)
console.log('step 2 browser checks: all passed')
