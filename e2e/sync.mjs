// Sync in real browsers, on the Firebase emulators under a made-up demo- project (never the real one), with
// two throwaway Chrome profiles as two devices (never your own data):
//  1. Firebase isn't loaded for Today; it loads when the sign-in window opens
//  2. first sign-in on an empty account uploads; a second device with its own data is asked, and merging
//     keeps both (journal texts, water adding up)
//  3. changes travel both ways; offline changes upload when back online
//  4. two tabs of one account: only one uploads, the other says so
//  5. deleting the cloud data from one device stops the other, which asks before uploading
//  6. signing out and keeping a copy
// Screenshots of the sign-in, merge and Settings screens at 390px and 1440px go to SHOTS (default: a temp folder).
// Run: node --experimental-websocket e2e/sync.mjs   (needs Java 21 for the emulators)
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { build, preview } from 'vite'

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const JAVA_HOME = process.env.JAVA_HOME || '/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const dir = mkdtempSync(join(tmpdir(), 'hb-sync-'))
const SHOTS = process.env.SHOTS || join(dir, 'shots')
mkdirSync(SHOTS, { recursive: true })
const out = join(dir, 'dist')

// a sync build, pointed at the emulators
process.env.VITE_SYNC = '1'
process.env.VITE_EMULATOR = '127.0.0.1'
await build({ logLevel: 'error', build: { outDir: out, emptyOutDir: true } })
const emu = spawn('firebase', ['emulators:start', '--only', 'auth,firestore', '--project', 'demo-hearthbloom'], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, JAVA_HOME } })
let log = ''
emu.stdout.on('data', (d) => (log += d)); emu.stderr.on('data', (d) => (log += d))
const server = await preview({ logLevel: 'error', build: { outDir: out }, preview: { port: 0, strictPort: false } })
const base = server.resolvedUrls.local[0]

async function browser(name) {
  const port = 9400 + Math.floor(Math.random() * 400)
  const proc = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${join(dir, name)}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' })
  let first
  for (let i = 0; i < 60 && !first; i++) { await sleep(250); try { first = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page') } catch {} }
  const newTab = async () => tab((await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()))
  return { proc, first: await tab(first), newTab }
}

/** One tab, driven over CDP. */
async function tab(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((r) => ws.addEventListener('open', r))
  let id = 0
  const wait = new Map()
  const errors = []
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data)
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text)
    if (m.method === 'Runtime.consoleAPICalled' && /error|warn/.test(m.params.type)) errors.push(m.params.args.map((x) => x.value ?? x.description).join(' '))
    wait.get(m.id)?.(m); wait.delete(m.id)
  })
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
  send('Runtime.enable')
  // errors as readable text (minified class names say nothing)
  send('Page.addScriptToEvaluateOnNewDocument', { source: `{ for (const k of ['error', 'warn']) { const e = console[k].bind(console); console[k] = (...a) => e(...a.map((x) => x instanceof Error || (x && typeof x === 'object' && 'message' in x) ? [x.name, x.code, x.message, (x.stack || '').split('\\n').slice(0, 3).join(' | ')].join(' :: ') : x)) } }` })
  const js = async (expression) => {
    const r = (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'page error')
    return r.result.value
  }
  const until = async (expr, what, ms = 15000) => {
    for (let t = 0; t < ms; t += 100) { if (await js(expr).catch(() => false)) return; await sleep(100) }
    throw new Error(`timed out waiting for ${what}`)
  }
  const click = (text, scope = 'body') => js(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(scope + ' button')})].find((x) => x.textContent.includes(${JSON.stringify(text)}) && !x.disabled); if (!b) throw new Error('no button ' + ${JSON.stringify(text)}); b.click(); return 1 })()`)
  const size = async (w) => { await send('Emulation.setDeviceMetricsOverride', { width: w, height: w < 768 ? 844 : 900, deviceScaleFactor: w < 768 ? 2 : 1, mobile: w < 768 }); await sleep(400) }
  const shot = async (file) => { const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); writeFileSync(join(SHOTS, file), Buffer.from(r.result.data, 'base64')) }
  let welcomed = false
  const go = async (path) => {
    await send('Page.enable'); await send('Page.navigate', { url: base + path })
    await until(`document.readyState === 'complete' && !!document.querySelector('main h1, main section')`, `${path} to load`)
    if (!welcomed) { welcomed = true; await js(`new Promise((r) => { const t0 = Date.now(); const f = () => { const x = [...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent === 'Not now'); if (x) { x.click(); r(1) } else if (Date.now() - t0 > 2500) r(0); else setTimeout(f, 50) }; f() })`) }
  }
  const nav = (label) => js(`[...document.querySelectorAll('nav a')].find((a) => a.getAttribute('title') === ${JSON.stringify(label)} || a.textContent.trim() === ${JSON.stringify(label)}).click(), 1`)
  const type = async (sel, text) => { await js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.focus(); el.setSelectionRange(el.value.length, el.value.length); return 1 })()`); await send('Input.insertText', { text }); await js(`document.querySelector(${JSON.stringify(sel)}).blur(), 1`) }
  const loaded = () => js(`performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /\\/assets\\/cloud-/.test(n)).length`)
  const status = () => js(`document.querySelector('[data-testid="sync-status"]')?.textContent ?? ''`)
  const fill = (sel, v) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('input', { bubbles: true })); return 1 })()`)
  const upload = async (sel, file) => {
    const { root } = (await send('DOM.getDocument')).result
    const { nodeId } = (await send('DOM.querySelector', { nodeId: root.nodeId, selector: sel })).result
    await send('DOM.setFileInputFiles', { nodeId, files: [file] })
  }
  const offline = (on) => send('Network.enable').then(() => send('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }))
  return { errors, fill, upload, js, until, click, size, shot, go, nav, type, loaded, status, offline, send, close: () => ws.close() }
}

let failed = false
const tabs = []
const check = async (name, fn) => {
  try { await fn(); console.log(`ok  ${name}`) } catch (e) {
    failed = true; console.log(`FAIL ${name}: ${e.message}`)
    for (const [n, t] of tabs) console.log(`  ${n} screen: ${(await t.js(`(document.querySelector('main textarea') ? 'TEXTAREA=' + JSON.stringify(document.querySelector('main textarea').value) + ' ' : '') + (document.querySelector('dialog[open]')?.textContent ?? '') + ' / ' + (document.getElementById('sync-h')?.parentElement.textContent ?? '')`).catch(() => '?')).slice(0, 400)}`)
    for (const [n, t] of tabs) { const errs = t.errors.splice(0); if (errs.length) console.log(`  ${n} console:\n    ${errs.slice(-8).join('\n    ').slice(0, 3000)}`) }
  }
}
const signIn = (t) => t.js(`window.hbTestSignIn('alice-google-id', 'alice@example.com'), 1`)
const water = (t) => t.js(`Number(document.querySelector('[aria-label^="A glass, "]')?.getAttribute('aria-label').match(/A glass, (\\d+)/)?.[1] ?? -1)`)
const page = (t) => t.js(`document.querySelector('main textarea')?.value ?? ''`)

const A = await browser('device-a'), B = await browser('device-b')
const a = A.first, b = B.first
tabs.push(['A', a], ['B', b])
try {
  for (let i = 0; i < 160 && !/All emulators ready/i.test(log); i++) await sleep(250)
  assert.match(log, /All emulators ready/, 'the emulators started')

  await check('Today loads without Firebase; opening sign-in loads it', async () => {
    await a.size(1440)
    await a.go('app')
    await a.js(`[...document.querySelectorAll('button')].find((x) => x.textContent.includes('Pour a glass')).click(), 1`)
    await a.until(`${'1'} && document.querySelector('[aria-label^="A glass, 1 "]') !== null`, 'one glass')
    assert.equal(await a.loaded(), 0, 'cloud code loaded on Today')
    await a.nav('Settings')
    await a.until(`[...document.querySelectorAll('button')].some((x) => x.textContent === 'Sign in to sync')`, 'the Sync section')
    assert.equal(await a.loaded(), 0, 'cloud code loaded on Settings')
    await a.click('Sign in to sync')
    await a.until(`[...document.querySelectorAll('dialog[open] button')].some((x) => x.textContent === 'Sign in with Google' && !x.disabled)`, 'sign-in ready')
    assert.equal(await a.loaded(), 1, 'cloud code after opening sign-in')
    await a.shot('signin-1440.png')
    await a.size(390); await a.shot('signin-390.png'); await a.size(1440)
  })

  await check('first sign-in on an empty account: this device uploads without asking', async () => {
    await signIn(a)
    await a.until(`!document.querySelector('dialog[open]') && /Up to date/.test(document.querySelector('[data-testid="sync-status"]')?.textContent ?? '')`, 'up to date')
    assert.match(await a.js(`document.body.textContent`), /Signed in as alice@example.com/)
  })

  await check('a second device with its own data is asked; merging keeps both', async () => {
    await b.size(1440)
    await b.go('app')
    for (let i = 0; i < 2; i++) await b.js(`[...document.querySelectorAll('button')].find((x) => x.textContent.includes('Pour a glass')).click(), 1`)
    await b.until(`document.querySelector('[aria-label^="A glass, 2 "]') !== null`, 'two glasses on B')
    await b.nav('Journal')
    await b.until(`!!document.querySelector('main textarea')`, 'the journal')
    await b.type('main textarea', 'Written on the laptop.')
    await b.nav('Settings')
    await b.until(`[...document.querySelectorAll('button')].some((x) => x.textContent === 'Sign in to sync')`, 'the Sync section')
    await b.click('Sign in to sync')
    await b.until(`[...document.querySelectorAll('dialog[open] button')].some((x) => x.textContent === 'Sign in with Google' && !x.disabled)`, 'sign-in ready')
    await signIn(b)
    await b.until(`document.getElementById('dlg-title')?.textContent === 'Your account has a planner too'`, 'the merge screen')
    await b.shot('merge-1440.png')
    await b.size(390); await b.shot('merge-390.png'); await b.size(1440)
    await b.click('Continue', 'dialog[open]')
    await b.until(`!document.querySelector('dialog[open]') && /Up to date/.test(document.querySelector('[data-testid="sync-status"]')?.textContent ?? '')`, 'B up to date')
    await b.nav('Today')
    await b.until(`document.querySelector('[aria-label^="A glass, 3 "]') !== null`, 'water 1 + 2 = 3 on B')
    await a.click('Sync now')
    await a.until(`/Up to date/.test(document.querySelector('[data-testid="sync-status"]')?.textContent ?? '') && !/Syncing/.test(document.querySelector('[data-testid="sync-status"]')?.textContent)`, 'A synced')
    await a.nav('Today')
    await a.until(`document.querySelector('[aria-label^="A glass, 3 "]') !== null`, 'water 3 on A')
    await a.nav('Journal')
    await a.until(`document.querySelector('main textarea')?.value === 'Written on the laptop.'`, "B's journal page on A")
  })

  await check('a change offline uploads when back online', async () => {
    await a.offline(true)
    await a.type('main textarea', ' And more, offline.')
    await a.nav('Settings')
    await a.click('Sync now')
    await a.until(`/offline/.test(document.querySelector('[data-testid="sync-status"]')?.textContent ?? '')`, 'the offline status')
    assert.match(await a.status(), /1 change waiting/)
    await a.offline(false)
    await a.click('Sync now')
    await a.until(`/Up to date/.test(document.querySelector('[data-testid="sync-status"]')?.textContent ?? '') && !/waiting/.test(document.querySelector('[data-testid="sync-status"]')?.textContent)`, 'uploaded')
    await b.nav('Settings'); await b.click('Sync now')
    await b.until(`/Up to date/.test(document.querySelector('[data-testid="sync-status"]')?.textContent ?? '')`, 'B synced')
    await b.nav('Journal')
    await b.until(`document.querySelector('main textarea')?.value === 'Written on the laptop. And more, offline.'`, "A's offline edit on B")
  })

  await check('Settings, signed in, at 1440 and 390', async () => {
    await a.nav('Settings')
    await a.until(`/Up to date/.test(document.querySelector('[data-testid="sync-status"]')?.textContent ?? '')`, 'status')
    await a.js(`document.getElementById('sync-h').scrollIntoView({ block: 'start' }), scrollBy(0, -16), 1`)
    await a.shot('settings-1440.png')
    await a.size(390); await a.js(`document.getElementById('sync-h').scrollIntoView({ block: 'start' }), scrollBy(0, -16), 1`); await a.shot('settings-390.png'); await a.size(1440)
  })

  await check('two tabs of one account: one uploads, the other says it syncs in another tab, and both see changes', async () => {
    const a2 = await A.newTab()
    await a2.size(1440)
    await a2.go('app/settings')
    await a2.until(`/in another tab/.test(document.querySelector('[data-testid="sync-status"]')?.textContent ?? '')`, 'the second tab deferring to the first')
    // a change in the second tab is uploaded by the first
    await a2.nav('Today')
    await a2.until(`[...document.querySelectorAll('button')].some((x) => x.textContent.includes('Pour a glass'))`, 'Today in tab 2')
    await a2.js(`[...document.querySelectorAll('button')].find((x) => x.textContent.includes('Pour a glass')).click(), 1`)
    await a2.until(`document.querySelector('[aria-label^="A glass, 4 "]') !== null`, 'water 4 in tab 2')
    await sleep(4000) // tab 1 runs a few seconds after another tab's change
    await a.until(`/Up to date/.test(document.querySelector('[data-testid="sync-status"]')?.textContent ?? '') && !/waiting/.test(document.querySelector('[data-testid="sync-status"]')?.textContent)`, 'tab 1 uploading tab 2\'s change', 20000)
    await b.nav('Settings'); await b.click('Sync now')
    await b.until(`/Up to date/.test(document.querySelector('[data-testid="sync-status"]')?.textContent ?? '')`, 'B synced')
    await b.nav('Today')
    await b.until(`document.querySelector('[aria-label^="A glass, 4 "]') !== null`, 'water 4 on B')
    tabs.push(['A2', a2])
  })

  await check('a photo added on A reaches B as a copy of at most 1280px; A keeps its own 1600px photo', async () => {
    const b64 = await a.js(`(async () => {
      const c = new OffscreenCanvas(3000, 2000); const g = c.getContext('2d')
      for (let i = 0; i < 400; i++) { g.fillStyle = 'hsl(' + (i * 37 % 360) + ' 70% 55%)'; g.fillRect((i * 97) % 3000, (i * 53) % 2000, 180, 120) }
      const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 })).arrayBuffer())
      let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s)
    })()`)
    const file = join(dir, 'sea.jpg')
    writeFileSync(file, Buffer.from(b64, 'base64'))
    // in-app navigation (a reload would hand uploading to the other tab)
    await a.js(`history.pushState(null, '', '/app/vision?add=1'), dispatchEvent(new PopStateEvent('popstate')), 1`)
    await a.until(`!!document.querySelector('dialog input[type=file]')`, 'the add dialog')
    await a.upload('dialog input[type=file]', file)
    await a.until(`!!document.querySelector('dialog img[alt="Chosen photo"]')`, 'photo preview')
    await a.fill('dialog input[maxlength="50"]', 'See the sea')
    await a.js(`document.querySelector('dialog form > button').click(), 1`)
    await a.until(`!document.querySelector('dialog[open]')`, 'dialog to close')
    await a.nav('Settings')
    await a.until(`indexedDB.databases().then((d) => new Promise((res) => { const q = indexedDB.open(d.find((x) => x.name.startsWith('hearthbloom-u-')).name); q.onsuccess = () => { q.result.transaction('photos').objectStore('photos').count().onsuccess = (e) => res(e.target.result === 1) } }))`, 'the photo saved on A')
    await a.click('Sync now')
    await a.until(`/Up to date/.test(document.querySelector('[data-testid="sync-status"]')?.textContent ?? '') && !/waiting/.test(document.querySelector('[data-testid="sync-status"]')?.textContent)`, 'the photo uploaded')
    await b.nav('Settings'); await b.click('Sync now')
    await b.until(`/Up to date/.test(document.querySelector('[data-testid="sync-status"]')?.textContent ?? '')`, 'B synced')
    const size = (t) => t.js(`indexedDB.databases().then((d) => new Promise((res) => { const q = indexedDB.open(d.find((x) => x.name.startsWith('hearthbloom-u-')).name); q.onsuccess = () => {
      q.result.transaction('photos').objectStore('photos').getAll().onsuccess = async (e) => { const p = e.target.result[0]; if (!p) return res(null); const bmp = await createImageBitmap(p.blob); res({ w: bmp.width, h: bmp.height, kb: Math.round(p.blob.size / 1000) }) } } }))`)
    const mine = await size(a), theirs = await size(b)
    console.log(`    photo on A: ${JSON.stringify(mine)}, on B: ${JSON.stringify(theirs)}`)
    assert.deepEqual([mine.w, mine.h], [1600, 1067])
    assert.deepEqual([theirs.w, theirs.h], [1280, 854])
    assert.ok(theirs.kb < 900, 'under 900 KB')
    await b.nav('Vision')
    await b.until(`[...document.querySelectorAll('img')].some((i) => i.complete && i.naturalWidth === 1280)`, 'the photo showing on B')
  })

  await check('"Delete my cloud data" on B: B keeps its planner signed out; A stops and asks before uploading', async () => {
    await b.nav('Settings')
    await b.click('Delete my cloud data')
    await b.until(`document.getElementById('dlg-title')?.textContent === 'Delete your cloud data?'`, 'the confirm')
    await b.click('Delete my cloud data', 'dialog[open]')
    await b.until(`[...document.querySelectorAll('button')].some((x) => x.textContent === 'Sign in to sync')`, 'B signed out')
    await b.nav('Today')
    await b.until(`document.querySelector('[aria-label^="A glass, 4 "]') !== null`, 'B kept its copy')
    await a.click('Sync now')
    await a.until(`/replaced from another device/.test(document.body.textContent)`, 'A asking')
    await a.js(`document.getElementById('sync-h').scrollIntoView({ block: 'start' }), scrollBy(0, -16), 1`)
    await a.shot('replaced-1440.png')
    await a.click("Upload this device's data instead"); await a.click("Yes, replace my account's data")
    await a.until(`/Up to date/.test(document.querySelector('[data-testid="sync-status"]')?.textContent ?? '')`, 'A uploaded after asking')
  })

  await check('sign out with "Keep a copy here": the planner stays, signed out, also after a reload', async () => {
    await a.click('Sign out')
    await a.until(`document.getElementById('dlg-title')?.textContent === 'Sign out of sync?'`, 'the sign-out choice')
    await a.click('Keep a copy here', 'dialog[open]')
    await a.until(`[...document.querySelectorAll('button')].some((x) => x.textContent === 'Sign in to sync')`, 'signed out')
    await a.until(`indexedDB.databases().then((d) => !d.some((x) => x.name.startsWith('hearthbloom-u-')))`, 'the account database deleted (the other tab let go of it)')
    await a.go('app')
    await a.until(`document.querySelector('[aria-label^="A glass, 4 "]') !== null`, 'water 4 kept after reload')
    assert.equal(await a.loaded(), 0, 'no cloud code once signed out')
  })
} finally {
  for (const x of [A, B]) x.proc.kill()
  await server.close()
  emu.kill('SIGINT')
  await sleep(2000)
}
console.log(`screenshots: ${SHOTS}`)
if (failed) { console.log(log.split('\n').slice(-15).join('\n')); process.exit(1) }
console.log('sync checks: all passed')
