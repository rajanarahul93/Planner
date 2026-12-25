// Browser checks for phase 3, in a throwaway Chrome profile (never your own data):
//  1. a photo is shrunk to 1600px and loses its EXIF/GPS data; a wrong file type gets a clear message
//  2. two tabs: a change in one shows in the other without a reload
// Run: node --experimental-websocket e2e/phase3.mjs  (starts Vite itself; set CHROME=/path/to/chrome if needed)
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const dir = mkdtempSync(join(tmpdir(), 'hb-e2e3-'))

const server = await createServer({ server: { port: 0, strictPort: false }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0]
const port = 9400 + Math.floor(Math.random() * 400)
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${join(dir, 'profile')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' })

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
  return { js, until, fill, go, upload, close: () => ws.close() }
}

let failed = false
const check = async (name, fn) => {
  try { await fn(); console.log(`ok  ${name}`) } catch (e) { failed = true; console.log(`FAIL ${name}: ${e.message}`) }
}

try {
  let first
  for (let i = 0; i < 60 && !first; i++) {
    await sleep(250)
    try { first = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page') } catch {}
  }
  const a = await tab(first)
  await a.go('app/vision?add=1')

  await check('photo: shrunk to 1600px, EXIF and GPS removed', async () => {
    // A 3000x2000 JPEG with an EXIF block that carries GPS tags, made in the page and saved to disk.
    const b64 = await a.js(`(async () => {
      const c = new OffscreenCanvas(3000, 2000); const g = c.getContext('2d')
      g.fillStyle = '#4f9cc4'; g.fillRect(0, 0, 3000, 2000); g.fillStyle = '#f2dcb0'; g.fillRect(0, 1300, 3000, 700)
      const jpg = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg' })).arrayBuffer())
      const text = new TextEncoder().encode('Exif\\0\\0MM\\0*\\0\\0\\0\\x08\\0\\0GPSLatitude 9.4981N GPSLongitude 76.3388E')
      const app1 = new Uint8Array([0xff, 0xe1, (text.length + 2) >> 8, (text.length + 2) & 255, ...text])
      const out = new Uint8Array([...jpg.slice(0, 2), ...app1, ...jpg.slice(2)])
      let s = ''; for (const x of out) s += String.fromCharCode(x); return btoa(s)
    })()`)
    const file = join(dir, 'backwaters.jpg')
    writeFileSync(file, Buffer.from(b64, 'base64'))
    assert.ok(Buffer.from(b64, 'base64').includes('GPSLatitude'), 'test photo should carry GPS data')
    await a.upload('dialog input[type=file]', file)
    await a.until(`!!document.querySelector('dialog img[alt="Chosen photo"]')`, 'photo preview')
    await a.fill('dialog input[maxlength="50"]', 'See the backwaters')
    await a.js(`document.querySelector('dialog form > button').click(), 1`)
    await a.until(`!document.querySelector('dialog[open]')`, 'dialog to close')
    const info = await a.js(`new Promise((res) => { const q = indexedDB.open('hearthbloom'); q.onsuccess = () => {
      q.result.transaction('photos').objectStore('photos').getAll().onsuccess = async (e) => {
        const p = e.target.result[0]; const bytes = new Uint8Array(await p.blob.arrayBuffer()); const bmp = await createImageBitmap(p.blob)
        const text = new TextDecoder('latin1').decode(bytes)
        res({ n: e.target.result.length, w: bmp.width, h: bmp.height, type: p.blob.type, exif: text.includes('Exif'), gps: text.includes('GPS') })
      } } })`)
    assert.deepEqual(info, { n: 1, w: 1600, h: 1067, type: 'image/jpeg', exif: false, gps: false })
  })

  await check('photo: a wrong file type is refused with a clear message', async () => {
    const file = join(dir, 'notes.txt')
    writeFileSync(file, 'not a picture')
    await a.js(`document.querySelector('header button').click(), 1`)
    await a.until(`!!document.querySelector('dialog[open] input[type=file]')`, 'dialog')
    await a.upload('dialog input[type=file]', file)
    await a.until(`/isn't a photo/.test(document.querySelector('dialog [role=alert]').textContent)`, 'the error message')
    await a.js(`document.querySelector('dialog[open]').close(), 1`)
  })

  await check('two tabs: a change in one shows in the other', async () => {
    const t = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(base + 'app/library')}`, { method: 'PUT' })).json()
    const b = await tab(t)
    await b.go('app/library')
    await a.go('app/library?add=1')
    await a.until(`!!document.querySelector('dialog[open] input[maxlength="80"]')`, 'the add-book dialog')
    await a.fill('dialog input[maxlength="80"]', 'Two Tab Tales')
    await a.fill('dialog input[type=number]', '120')
    await a.js(`document.querySelector('dialog form > button').click(), 1`)
    await b.until(`!!document.querySelector('[aria-label^="Current book: Two Tab Tales, page 0 of 120"]')`, 'the new book in the other tab')
    // log pages in the second tab; the first shows them
    await b.fill('#log-now', '15')
    await b.js(`[...document.querySelectorAll('section[aria-label="Reading now"] button')].find((x) => /Log pages/.test(x.textContent)).click(), 1`)
    await a.until(`!!document.querySelector('[aria-label^="Current book: Two Tab Tales, page 15 of 120"]')`, 'logged pages in the first tab')
    b.close()
  })
} finally {
  chrome.kill()
  await server.close()
}
if (failed) process.exit(1)
console.log('phase 3 browser checks: all passed')
