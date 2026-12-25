// Browser checks for phase 4, in a throwaway Chrome profile (never your own data):
//  1. quick capture: one line becomes an event, an expense, reading and a mood; one undo reverses it all
//  2. calendar: drag a tray task into a slot, move it with the keyboard, overlaps sit side by side
//  3. journal: text typed just before a reload survives; two tabs see each other's writing
// Run: node --experimental-websocket e2e/phase4.mjs  (starts Vite itself; set CHROME=/path/to/chrome if needed)
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const dir = mkdtempSync(join(tmpdir(), 'hb-e2e4-'))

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
  return { js, until, fill, go, upload, send, close: () => ws.close() }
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
  await a.go('app')
  await a.until(`!!document.getElementById('capture')`, 'quick capture')
  const rows = (store) => a.js(`new Promise((res) => { indexedDB.open('hearthbloom').onsuccess = (e) => { const q = e.target.result.transaction('${store}').objectStore('${store}').getAll(); q.onsuccess = () => res(q.result) } })`)
  const type = async (sel, text) => { await a.js(`document.querySelector(${JSON.stringify(sel)}).focus(), 1`); await a.send('Input.insertText', { text }) }
  const mouse = (type, x, y) => a.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 })
  const key = (key, code, vk, modifiers = 0) => a.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: vk, modifiers })
  const drag = async (from, to) => { await mouse('mousePressed', ...from); for (let i = 1; i <= 8; i++) { await mouse('mouseMoved', from[0] + (to[0] - from[0]) * i / 8, from[1] + (to[1] - from[1]) * i / 8); await sleep(20) } await mouse('mouseReleased', ...to); await sleep(300) }
  await a.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })

  await check('quick capture: Ctrl+K focuses it; one line saves four things; one undo reverses all of them', async () => {
    await a.js(`document.body.focus(), 1`)
    await key('k', 'KeyK', 75, 2)
    await a.until(`document.activeElement.id === 'capture'`, 'Ctrl+K to focus quick capture')
    await type('#capture', 'dentist tue 3pm, spent 120 on lunch, slept 7h, feeling good')
    await a.until(`document.querySelectorAll('[data-chip]').length === 4`, 'four chips')
    await a.js(`document.querySelector('section[aria-labelledby="capture-h"] form button:last-of-type').click(), 1`)
    await a.until(`/Saved 4 things/.test(document.querySelector('div.fixed[aria-live]')?.textContent ?? '')`, 'the saved toast')
    await sleep(200)
    assert.equal((await rows('plans')).filter((p) => p.title === 'Dentist' && p.start === 900).length, 1)
    assert.equal((await rows('expenses')).filter((e) => e.amount === 12000).length, 1)
    assert.equal((await rows('sleep')).length, 1)
    assert.equal((await rows('moods'))[0]?.mood, 4)
    await a.js(`[...document.querySelectorAll('div.fixed[aria-live] button')].find((b) => /Undo/.test(b.textContent)).click(), 1`)
    await sleep(300)
    assert.deepEqual([(await rows('plans')).length, (await rows('expenses')).length, (await rows('sleep')).length, (await rows('moods')).length], [0, 0, 0, 0])
  })

  await check('calendar: a tray task dragged into a slot snaps there; keys move it; overlaps sit side by side', async () => {
    await a.go('app/calendar')
    await a.until(`!!document.querySelector('[data-col]')`, 'the week')
    await type('#new-task', 'Renew passport'); await a.js(`document.getElementById('new-task').form.requestSubmit(), 1`); await sleep(200)
    await a.js(`document.getElementById('new-task').blur(), 1`)
    const cols = await a.js(`[...document.querySelectorAll('[data-col]')].map((c) => c.dataset.col)`)
    await a.js(`document.querySelector('[data-col]').closest('.overflow-y-auto').scrollTop = 8 * 48, 1`); await sleep(100)
    const from = await a.js(`(() => { const r = document.querySelector('section[aria-labelledby="tray-h"] li').getBoundingClientRect(); return [r.x + 60, r.y + r.height / 2] })()`)
    const to = await a.js(`(() => { const r = document.querySelectorAll('[data-col]')[3].getBoundingClientRect(); return [r.x + r.width / 2, r.y + 10 * 48 + 4] })()`)
    await drag(from, to)
    let t = (await rows('plans')).find((p) => p.title === 'Renew passport')
    assert.deepEqual([t.day, t.start, t.end], [cols[3], 600, 660])
    await a.js(`document.querySelector('[data-block="${t.id}"] [role=button]').focus(), 1`)
    await key('ArrowDown', 'ArrowDown', 40); await key('ArrowRight', 'ArrowRight', 39); await sleep(300)
    t = (await rows('plans')).find((p) => p.id === t.id)
    assert.deepEqual([t.day, t.start], [cols[4], 615])
    // a second event at the same time sits beside it
    await a.js(`[...document.querySelectorAll('main header button')].find((b) => /Event/.test(b.textContent)).click(), 1`)
    await a.until(`!!document.querySelector('dialog[open]')`, 'the event dialog')
    await a.fill('dialog input[maxlength="80"]', 'Overlap')
    await a.fill('dialog input[type=date]', cols[4])
    await a.fill('dialog input[type=time]', '10:00')
    await a.js(`[...document.querySelectorAll('dialog form button')].find((b) => b.textContent === 'Save').click(), 1`)
    await a.until(`!document.querySelector('dialog[open]')`, 'dialog to close')
    const o = (await rows('plans')).find((p) => p.title === 'Overlap')
    await a.until(`!!document.querySelector('[data-block="${o.id}"]')`, 'the overlapping event')
    assert.ok(await a.js(`(() => { const x = document.querySelector('[data-block="${t.id}"]').getBoundingClientRect(), y = document.querySelector('[data-block="${o.id}"]').getBoundingClientRect(); return x.right <= y.left + 1 || y.right <= x.left + 1 })()`), 'overlapping events should not cover each other')
  })

  await check('journal: words typed just before a reload are kept, and two tabs see each other', async () => {
    await a.go('app/journal')
    await a.until(`!!document.getElementById('entry')`, 'the journal page')
    await type('#entry', 'Quiet morning.')
    await sleep(50)
    await a.go('app/journal') // before the autosave pause
    await a.until(`document.getElementById('entry')?.value === 'Quiet morning.'`, 'the text after reload')
    await sleep(900)
    assert.equal((await rows('journal'))[0]?.text, 'Quiet morning.')
    const t = await (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(base + 'app/journal')}`, { method: 'PUT' })).json()
    const b = await tab(t)
    await b.go('app/journal')
    await b.until(`document.getElementById('entry')?.value === 'Quiet morning.'`, 'the entry in tab two')
    await a.js(`(() => { const el = document.getElementById('entry'); el.focus(); el.setSelectionRange(el.value.length, el.value.length); return 1 })()`)
    await a.send('Input.insertText', { text: ' Tea on the step.' })
    await b.until(`document.getElementById('entry').value === 'Quiet morning. Tea on the step.'`, 'tab one\u2019s words in tab two', 4000)
    await b.js(`document.getElementById('good-0').focus(), 1`)
    await b.send('Input.insertText', { text: 'Sunlight' })
    await a.until(`document.getElementById('good-0').value === 'Sunlight'`, 'tab two\u2019s words in tab one', 4000)
    b.close()
  })

  await check('notes: a quick-capture note shows on Notes; search narrows it; pin moves it first', async () => {
    await a.go('app')
    await a.until(`!!document.getElementById('capture')`, 'quick capture')
    await type('#capture', 'note: buy a reading lamp; note: call the plumber')
    await a.until(`document.querySelectorAll('[data-chip]').length === 2`, 'two note chips')
    await a.js(`document.querySelector('section[aria-labelledby="capture-h"] form button:last-of-type').click(), 1`)
    await a.go('app/notes')
    await a.until(`document.querySelectorAll('main li').length === 2`, 'two notes')
    await type('#note-search', 'lamp')
    await a.until(`document.querySelectorAll('main li').length === 1 && /reading lamp/.test(document.querySelector('main li').textContent)`, 'search to narrow to one')
    await a.fill('#note-search', '')
    await a.until(`document.querySelectorAll('main li').length === 2`, 'both again')
    const last = await a.js(`document.querySelectorAll('main li')[1].textContent`)
    await a.js(`document.querySelectorAll('main li')[1].querySelector('[aria-label="Pin note"]').click(), 1`)
    const key = last.includes('plumber') ? 'plumber' : 'lamp'
    await a.until(`document.querySelectorAll('main li')[0].textContent.includes('${key}')`, 'the pinned note first')
  })

  await check('weekly reset: answers and the step are kept when you leave; it resumes where you were', async () => {
    await a.go('app/reset')
    await a.until(`!!document.getElementById('well')`, 'step one')
    await type('#well', 'Walked most mornings.')
    await a.js(`[...document.querySelectorAll('section[aria-labelledby="reset-h"] button')].find((x) => /Next|Save choices/.test(x.textContent)).click(), 1`)
    await a.until(`document.getElementById('reset-h').textContent === 'What can wait'`, 'step two')
    await a.go('app')
    await a.go('app/reset')
    await a.until(`document.getElementById('reset-h')?.textContent === 'What can wait'`, 'resume at step two')
    await a.js(`[...document.querySelectorAll('section[aria-labelledby="reset-h"] button')].find((x) => /Back/.test(x.textContent)).click(), 1`)
    await a.until(`document.getElementById('well')?.value === 'Walked most mornings.'`, 'the answer kept')
  })

  await check('year view: arrow keys move between days and the detail follows; Up keeps the date in the month before', async () => {
    await a.go('app/year')
    await a.until(`!!document.querySelector('[data-day][tabindex="0"]')`, 'the grid')
    const start = await a.js(`document.querySelector('[data-day][tabindex="0"]').dataset.day`)
    await a.js(`document.querySelector('[data-day][tabindex="0"]').focus(), 1`)
    await a.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 })
    await a.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 })
    await a.until(`document.activeElement.dataset.day < ${JSON.stringify(start)}`, 'focus moved back a day')
    await a.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 })
    await a.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 })
    const [y, m, d] = start.split('-').map(Number)
    const want = new Date(y, m - 1, d - 1); want.setDate(1); want.setMonth(want.getMonth() - 1)
    await a.until(`document.activeElement.dataset.day.slice(0, 7) === ${JSON.stringify(`${want.getFullYear()}-${String(want.getMonth() + 1).padStart(2, '0')}`)}`, 'a month up')
    await a.until(`document.querySelector('[aria-live=polite] p').textContent.includes(new Date(...document.activeElement.dataset.day.split('-').map((x, i) => i === 1 ? x - 1 : +x)).toLocaleDateString(undefined, { day: 'numeric', month: 'long' }))`, 'detail shows the focused day')
  })
} finally {
  chrome.kill()
  await server.close()
}
if (failed) process.exit(1)
console.log('phase 4 browser checks: all passed')
