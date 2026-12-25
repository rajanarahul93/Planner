// A tab left open across a deploy, on the Firebase hosting emulator with a made-up demo- project
// (never the real one), in a throwaway Chrome profile (never your own data):
//  1. HTML on every route is served no-cache; /assets/* immutable for a year
//  2. build 1 is open; build 2 replaces it; a page the old tab never loaded shows "A new version is ready"
//  3. it never reloads by itself; Reload lets typed journal text finish saving, then loads build 2
//  4. offline, it says so instead
// Run: node --experimental-websocket e2e/updates.mjs  (overwrites dist/; run `npm run build` before deploying)
import { spawn } from 'node:child_process'
import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { build } from 'vite'

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const dir = mkdtempSync(join(tmpdir(), 'hb-upd-'))
const base = 'http://127.0.0.1:5050/'
// each build names its files differently, as two real deploys would
const make = (tag) => build({ logLevel: 'error', build: { emptyOutDir: true, rollupOptions: { output: { entryFileNames: `assets/[name]-[hash]-${tag}.js`, chunkFileNames: `assets/[name]-[hash]-${tag}.js` } } } })

await make('b1')
const emu = spawn('firebase', ['emulators:start', '--only', 'hosting', '--project', 'demo-hearthbloom'], { stdio: ['ignore', 'pipe', 'pipe'] })
let log = ''
emu.stdout.on('data', (d) => (log += d)); emu.stderr.on('data', (d) => (log += d))
const port = 9400 + Math.floor(Math.random() * 400)
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${join(dir, 'profile')}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' })

let failed = false
const check = async (name, fn) => { try { await fn(); console.log(`ok  ${name}`) } catch (e) { failed = true; console.log(`FAIL ${name}: ${e.message}`) } }

try {
  for (let i = 0; i < 120 && !/All emulators ready|hosting.*5050/i.test(log); i++) await sleep(250)
  for (let i = 0; i < 40; i++) { try { if ((await fetch(base)).ok) break } catch {} await sleep(250) }

  await check('HTML is no-cache on every route; page files are immutable for a year', async () => {
    for (const path of ['', 'app', 'app/tasks', 'index.html', 'some/unknown/link']) {
      const r = await fetch(base + path)
      assert.equal(r.headers.get('cache-control'), 'no-cache', `/${path}`)
      assert.match(r.headers.get('content-type'), /text\/html/)
    }
    const js = readdirSync('dist/assets').find((f) => f.endsWith('-b1.js'))
    assert.equal((await fetch(base + 'assets/' + js)).headers.get('cache-control'), 'public, max-age=31536000, immutable')
    // a missing page file is a real 404, never the app page
    const gone = await fetch(base + 'assets/index-doesnotexist.js')
    assert.equal(gone.status, 404, 'missing asset status')
    assert.doesNotMatch(await gone.text(), /<div id="root">/, 'missing asset must not be the app page')
    console.log(`    missing asset: ${gone.status}, Cache-Control: ${gone.headers.get('cache-control')}`)
  })

  let ws, id = 0
  for (let i = 0; i < 60 && !ws; i++) { await sleep(250); try { const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page'); if (t) ws = new WebSocket(t.webSocketDebuggerUrl) } catch {} }
  await new Promise((r) => ws.addEventListener('open', r))
  const wait = new Map()
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); wait.delete(m.id) })
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
  const js = async (expression) => { const r = (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'page error'); return r.result.value }
  const until = async (expr, what, ms = 10000) => { for (let t = 0; t < ms; t += 100) { if (await js(expr).catch(() => false)) return; await sleep(100) } throw new Error(`timed out waiting for ${what}`) }
  const nav = (label) => js(`[...document.querySelectorAll('nav a')].find((a) => a.getAttribute('title') === ${JSON.stringify(label)} || a.textContent.trim() === ${JSON.stringify(label)}).click(), 1`)
  const journal = () => js(`new Promise((res) => indexedDB.open('hearthbloom').onsuccess = (e) => e.target.result.transaction('journal').objectStore('journal').getAll().onsuccess = (q) => res(q.target.result.map((r) => r.text).join('|')))`)
  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await send('Page.navigate', { url: base + 'app' })
  await until(`!!document.querySelector('dialog[open] #your-name')`, 'the welcome')
  await js(`[...document.querySelectorAll('dialog[open] button')].find((x) => x.textContent === 'Not now').click(), 1`)

  await check('an old tab across a deploy: notice, no reload loop, typed text kept, Reload gets the new build', async () => {
    // build 1: open the journal and start typing
    await nav('Journal')
    await until(`!!document.querySelector('main textarea')`, 'the journal')
    await js(`document.querySelector('main textarea').focus(), 1`)
    await send('Input.insertText', { text: 'Written just before the update' })
    await js('window.__sameTab = 1')
    // deploy build 2 while the tab stays open
    await make('b2')
    assert.ok(!readdirSync('dist/assets').some((f) => f.endsWith('-b1.js')), 'build 1 files are gone')
    // straight to a page this tab never loaded (before the journal's typing pause)
    await nav('Notes')
    await until(`document.getElementById('new-version-h')?.textContent === 'A new version is ready'`, 'the notice')
    await sleep(3000)
    assert.equal(await js('window.__sameTab'), 1, 'it reloaded by itself')
    assert.match(await journal(), /Written just before the update/, 'leaving the journal saved what was typed')
    await js(`[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Reload')).click(), 1`)
    await until(`window.__sameTab === undefined && document.readyState === 'complete'`, 'the reload')
    await until(`document.querySelector('main h1')?.textContent === 'Notes'`, 'the Notes page from build 2')
    assert.ok(await js(`[...document.scripts].some((s) => /-b2\\.js$/.test(s.src))`), 'build 2 is running')
    await nav('Journal')
    await until(`document.querySelector('main textarea')?.value === 'Written just before the update'`, 'the text after reload')
  })

  await check('rollback: a tab that hit a missing file loads normally once the build is back', async () => {
    // build 2 is running; replace it with build 1 so build 2's files are gone
    await make('b1')
    await js('window.__sameTab = 3')
    await nav('Goals') // never loaded in this tab: its build 2 file is now missing
    await until(`document.getElementById('new-version-h')?.textContent === 'A new version is ready'`, 'the notice')
    // roll back to build 2: the file exists again
    await make('b2')
    await js(`[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Reload')).click(), 1`)
    await until(`window.__sameTab === undefined && document.readyState === 'complete'`, 'the reload')
    await until(`document.querySelector('main h1')?.textContent === 'Goals'`, 'Goals loading normally after the rollback')
    assert.equal(await js(`!!document.getElementById('new-version-h')`), false)
  })

  await check('offline, a page that was never downloaded says so, and nothing reloads', async () => {
    await js('window.__sameTab = 2')
    await send('Network.enable')
    await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
    await nav('Year')
    await until(`document.getElementById('new-version-h')?.textContent === "You're offline"`, 'the offline notice')
    await sleep(2000)
    assert.equal(await js('window.__sameTab'), 2)
    await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  })
  ws.close()
} finally {
  chrome.kill()
  emu.kill('SIGINT')
  await sleep(1500)
}
if (failed) { console.log(log.split('\n').slice(-15).join('\n')); process.exit(1) }
console.log('update checks: all passed')
