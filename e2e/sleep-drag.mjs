// Browser check for the sleep dial: fast and slow drags, mouse and touch, must save where the pointer is released.
// Run: npm run e2e  (starts Vite itself; needs Chrome, or set CHROME=/path/to/chrome)
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const DIAL = { w: 260, h: 172, cx: 130, cy: 132, r: 104 } // keep in step with DIAL in src/cards/DayCards.tsx
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const server = await createServer({ server: { port: 0, strictPort: false }, logLevel: 'error' })
await server.listen()
const url = server.resolvedUrls.local[0] + 'app'
const port = 9400 + Math.floor(Math.random() * 400)
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'hb-e2e-'))}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' })
let ws
try {
  for (let i = 0; i < 60 && !ws; i++) {
    await sleep(250)
    try { const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page'); if (t) ws = new WebSocket(t.webSocketDebuggerUrl) } catch {}
  }
  await new Promise((r) => ws.addEventListener('open', r))
  let id = 0
  const wait = new Map()
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); wait.delete(m.id) })
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
  const js = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.result.value

  const slider = `document.querySelector('section[aria-labelledby="sleep-h"] [role=slider]')`
  const value = () => js(`+${slider}.getAttribute('aria-valuenow')`)
  const logged = () => js(`${slider}.getAttribute('aria-valuetext')`)
  // client point on the arc for a number of minutes (0 = left end, 720 = right end)
  const at = async (min) => {
    const r = await js(`(() => { const r = ${slider}.querySelector('svg').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height } })()`)
    const a = Math.PI * (1 - min / 720)
    return { x: r.x + ((DIAL.cx + DIAL.r * Math.cos(a)) / DIAL.w) * r.w, y: r.y + ((DIAL.cy - DIAL.r * Math.sin(a)) / DIAL.h) * r.h }
  }
  const path = async (from, to, n) => Promise.all(Array.from({ length: n + 1 }, (_, i) => at(from + ((to - from) * i) / n)))

  const mouse = async (pts, gap) => {
    const ev = (type, p) => send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 })
    if (gap === 0) { // fire everything back to back, before React can re-render
      await Promise.all([ev('mousePressed', pts[0]), ...pts.slice(1).map((p) => ev('mouseMoved', p)), ev('mouseReleased', pts.at(-1))])
    } else {
      await ev('mousePressed', pts[0])
      for (const p of pts.slice(1)) { await ev('mouseMoved', p); await sleep(gap) }
      await ev('mouseReleased', pts.at(-1))
    }
  }
  const touch = async (pts, gap) => {
    const ev = (type, p) => send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p.x, y: p.y, id: 1 }] : [] })
    if (gap === 0) {
      await Promise.all([ev('touchStart', pts[0]), ...pts.slice(1).map((p) => ev('touchMove', p)), ev('touchEnd')])
    } else {
      await ev('touchStart', pts[0])
      for (const p of pts.slice(1)) { await ev('touchMove', p); await sleep(gap) }
      await ev('touchEnd')
    }
  }

  await send('Page.enable')
  for (const [kind, drag, size] of [['mouse', mouse, [1440, 900, false]], ['touch', touch, [390, 844, true]]]) {
    await send('Emulation.setDeviceMetricsOverride', { width: size[0], height: size[1], deviceScaleFactor: 1, mobile: size[2] })
    await send('Emulation.setTouchEmulationEnabled', { enabled: kind === 'touch' })
    await send('Page.navigate', { url })
    await sleep(2500)
    // a cold Vite start can take longer than the fixed wait: wait for the sleep card itself
    for (let t = 0; t < 15000 && !(await js(`!!document.querySelector('section[aria-labelledby="sleep-h"]')`)); t += 100) await sleep(100)
    await js(`new Promise((r) => { const t0 = Date.now(); const f = () => { const x = [...document.querySelectorAll('dialog[open] button')].find((b) => b.textContent === 'Not now'); if (x) { x.click(); r(1) } else if (Date.now() - t0 > 2500) r(0); else setTimeout(f, 50) }; f() })`) // the first-visit name prompt
    await js(`document.querySelector('[aria-label="Open Sleep"]')?.click(), 1`) // phones fold the card until tapped
    for (let t = 0; t < 5000 && !(await js(`!!${slider}`)); t += 100) await sleep(100)
    await sleep(300)
    await js(`${slider}.scrollIntoView({ block: 'center' }), 1`)
    await sleep(300)
    const scroll0 = await js('scrollY')
    const cases = [
      ['fast, 3 moves', 465, 630, 3, 0],
      ['fast from 0', 0, 300, 3, 0],
      ['slow', 120, 540, 14, 40],
    ]
    for (const [name, from, to, n, gap] of cases) {
      await drag(await path(from, to, n), gap)
      await sleep(250)
      assert.equal(await value(), to, `${kind} ${name}: expected ${to} min, got ${await value()} (${await logged()})`)
      console.log(`ok  ${kind} ${name}: ${await logged()}`)
    }
    assert.equal(await js('scrollY'), scroll0, `${kind}: dragging scrolled the page`)
    // what was shown is what was saved
    await send('Page.reload'); await sleep(2500)
    await js(`document.querySelector('[aria-label="Open Sleep"]')?.click(), 1`); await sleep(300)
    assert.equal(await value(), 540, `${kind}: value not saved`)
    await js(`indexedDB.deleteDatabase('hearthbloom'), 1`)
  }
  console.log('sleep drag: all passed')
} finally {
  ws?.close(); chrome.kill(); await server.close()
}
