// Browser checks for To-do, in a throwaway Chrome profile (never your own data):
//  the Today card (add, keyboard tick, undo), two tabs, repeats, timed tasks on the calendar,
//  move to tomorrow, reorder, goal steps, 44px targets, and phone Today height.
// Run: node --experimental-websocket e2e/phase6.mjs  (starts Vite itself; set CHROME=/path/to/chrome if needed)
import { spawn } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const dir = mkdtempSync(join(tmpdir(), 'hb-e2e6-'))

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
const firstPage = async (p) => {
  for (let i = 0; i < 60; i++) {
    await sleep(250)
    try { const t = (await (await fetch(`http://127.0.0.1:${p}/json`)).json()).find((x) => x.type === 'page'); if (t) return t } catch {}
  }
  throw new Error('Chrome did not start')
}
const rows = (t, store) => t.js(`new Promise((res) => { indexedDB.open('hearthbloom').onsuccess = (e) => { const q = e.target.result.transaction('${store}').objectStore('${store}').getAll(); q.onsuccess = () => res(q.result) } })`)
const click = (t, text) => t.js(`(() => { const b = [...document.querySelectorAll('button, a')].find((x) => x.textContent.trim() === ${JSON.stringify(text)}); if (!b) throw new Error('no button: ' + ${JSON.stringify(text)}); b.click(); return 1 })()`)

const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const tasks = async (t) => (await rows(t, 'plans')).filter((p) => p.kind === 'task')
const enter = async (t) => { for (const type of ['keyDown', 'keyUp']) await t.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) }) }
const add = async (t, sel, text) => { await t.js(`document.querySelector(${JSON.stringify(sel)}).focus(), 1`); await t.send('Input.insertText', { text }); await enter(t); await sleep(250) }
const row = (title) => `[...document.querySelectorAll('li[data-task]')].find((l) => l.querySelector(':scope > button:nth-of-type(2) > span')?.textContent === ${JSON.stringify(title)})`
const press = (t, label) => t.js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.getAttribute('aria-label') === ${JSON.stringify(label)}); if (!b) throw new Error('no button: ' + ${JSON.stringify(label)}); b.click(); return 1 })()`)
const openDone = (t) => t.js(`[...document.querySelectorAll('button[aria-expanded="false"]')].find((x) => /^Done/.test(x.textContent))?.click(), 1`)

try {
  const a = await tab(await firstPage(port))
  await a.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await a.go('app')

  await check('Today card: the one-line box adds for today, Enter ticks from the keyboard, undo brings it back', async () => {
    await a.until(`!!document.getElementById('todo-add')`, 'the To-do card')
    await add(a, '#todo-add', 'buy milk')
    await a.until(`!!${row('Buy milk')}`, 'Buy milk on the card')
    assert.equal((await tasks(a)).find((p) => p.title === 'Buy milk').day, day(0))
    await a.js(`${row('Buy milk')}.querySelector('button').focus(), 1`)
    await enter(a)
    await a.until(`!${row('Buy milk')}`, 'a done task leaves the card')
    assert.equal((await tasks(a)).find((p) => p.title === 'Buy milk').done, true)
    await a.js(`[...document.querySelectorAll('div.fixed[aria-live] button')].find((x) => /Undo/.test(x.textContent)).click(), 1`)
    await a.until(`!!${row('Buy milk')}`, 'undo')
    await add(a, '#todo-add', 'call bank tomorrow')
    assert.equal((await tasks(a)).find((p) => p.title === 'Call bank')?.day, day(1))
    assert.ok(await a.js(`[...document.querySelectorAll('section[aria-labelledby="todo-h"] a')].some((x) => x.textContent.includes('See all') && x.getAttribute('href') === '/app/tasks')`))
  })

  const b = await tab(await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json())
  await b.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await check('two tabs: a tick in one shows in the other', async () => {
    await b.go('app/tasks')
    await b.until(`!!${row('Buy milk')}`, 'Buy milk on the page')
    assert.match(await b.js(`document.getElementById('t-next').closest('section').textContent`), /Call bank/)
    await a.js(`${row('Buy milk')}.querySelector('button').click(), 1`)
    await b.until(`!document.getElementById('t-today')`, 'the other tab sees it done')
    await openDone(b)
    await b.until(`${row('Buy milk')}?.querySelector('button').getAttribute('aria-pressed') === 'true'`, 'in Done, ticked')
  })

  await check('repeating: ticking makes only the next one, and ticking again does not make another', async () => {
    await add(b, '#tasks-add', 'pay rent every month')
    await b.until(`!!${row('Pay rent')}`, 'Pay rent added')
    await b.js(`${row('Pay rent')}.querySelector('button').click(), 1`)
    await sleep(300)
    let rent = (await tasks(b)).filter((p) => p.title === 'Pay rent')
    assert.equal(rent.length, 2)
    const next = rent.find((p) => !p.done)
    assert.equal(next.repeat, 'monthly')
    assert.ok(next.day > day(0), next.day)
    // untick the first, tick it again: still exactly two
    await press(b, 'Pay rent: done. Mark not done')
    await sleep(200)
    await press(b, 'Pay rent: mark done')
    await sleep(300)
    rent = (await tasks(b)).filter((p) => p.title === 'Pay rent')
    assert.equal(rent.length, 2, rent.map((p) => p.day).join(','))
  })

  await check('a task with a time shows on the calendar; ticking it there ticks it in To-do', async () => {
    await add(b, '#tasks-add', 'dentist tomorrow 3pm')
    assert.equal((await tasks(b)).find((p) => p.title === 'Dentist')?.start, 900)
    await a.go(`app/calendar?day=${day(1)}`)
    await a.until(`!![...document.querySelectorAll('[aria-label]')].find((x) => /^Dentist, task,/.test(x.getAttribute('aria-label')))`, 'the calendar block')
    await press(a, 'Mark Dentist done')
    await openDone(b)
    await b.until(`${row('Dentist')}?.querySelector('button').getAttribute('aria-pressed') === 'true'`, 'To-do shows Dentist done')
  })

  await check('move to tomorrow in one tap; reorder from buttons and Alt+arrows, kept after a reload', async () => {
    for (const t of ['first thing', 'second thing', 'third thing']) await add(b, '#tasks-add', t)
    await press(b, 'Move First thing to tomorrow')
    await sleep(250)
    assert.equal((await tasks(b)).find((p) => p.title === 'First thing').day, day(1))
    const order = () => b.js(`[...document.getElementById('t-none').closest('section').querySelectorAll('li[data-task] > button:nth-of-type(2) > span:first-child')].map((s) => s.textContent)`)
    assert.deepEqual(await order(), ['Second thing', 'Third thing'])
    await b.js(`[...document.querySelectorAll('button')].find((x) => x.textContent.includes('Reorder')).click(), 1`)
    await press(b, 'Move Third thing up')
    await b.until(`[...document.getElementById('t-none').closest('section').querySelectorAll('li[data-task]')][0].textContent.startsWith('Third')`, 'moved up')
    // Alt+Down on the title moves it back
    await b.js(`${row('Third thing')}.querySelectorAll('button')[1].focus(), 1`)
    await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40, modifiers: 1 })
    await sleep(250)
    assert.deepEqual(await order(), ['Second thing', 'Third thing'])
    await press(b, 'Move Third thing up')
    await sleep(300)
    await b.go('app/tasks')
    assert.deepEqual(await order(), ['Third thing', 'Second thing'])
    const small = await b.js(`[...document.querySelectorAll('main button, main input, main a')].map((e) => e.getBoundingClientRect()).filter((r) => r.width && (r.width < 44 || r.height < 44)).length`)
    assert.equal(small, 0, 'every control is at least 44px')
  })

  await check('a goal step on the To-do list: ticking it ticks the step', async () => {
    await a.go('app/goals')
    await a.js(`new Promise((res) => indexedDB.open('hearthbloom').onsuccess = (e) => { const t = e.target.result.transaction(['goals', 'plans'], 'readwrite')
      t.objectStore('goals').put({ id: 'g1', title: 'Run a 5k', steps: [{ id: 's1', text: 'Buy shoes', done: false, planId: 'p1' }], at: 1, order: 0 })
      t.objectStore('plans').put({ id: 'p1', kind: 'task', title: 'Buy shoes', at: 1, goalId: 'g1', stepId: 's1' })
      t.oncomplete = res })`)
    await b.go('app/tasks')
    await b.until(`!!${row('Buy shoes')}`, 'the step task')
    assert.match(await b.js(`${row('Buy shoes')}.textContent`), /Run a 5k/)
    await press(b, 'Buy shoes: mark done')
    await sleep(300)
    assert.equal((await rows(b, 'goals')).find((g) => g.id === 'g1').steps[0].done, true)
  })

  await check('phone Today stays under 3,100px with 5 habits and 3 tasks', async () => {
    await a.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
    // keep exactly three on Today: Buy milk is done; clear the others off Today and the no-date list
    await a.js(`new Promise((res) => indexedDB.open('hearthbloom').onsuccess = (e) => { const t = e.target.result.transaction('plans', 'readwrite'); const s = t.objectStore('plans')
      s.getAll().onsuccess = (q) => { for (const p of q.target.result) if (p.kind === 'task' && !p.done) s.delete(p.id)
        s.put({ id: 'x1', kind: 'task', title: 'Return library books', day: '${day(-2)}', at: 1 })
        s.put({ id: 'x2', kind: 'task', title: 'Call the bank about the card', day: '${day(0)}', start: 900, end: 930, at: 2 })
        s.put({ id: 'x3', kind: 'task', title: 'Water the balcony plants', repeat: 'weekly', at: 3 }) }
      t.oncomplete = res })`)
    await a.go('app')
    await sleep(800)
    assert.equal(await a.js(`document.querySelectorAll('section[aria-labelledby="todo-h"] li[data-task]').length`), 3)
    assert.equal(await a.js(`document.querySelectorAll('section[aria-labelledby="habits-h"] li').length`), 5)
    const h = await a.js('document.documentElement.scrollHeight')
    assert.ok(h < 3100, `${h}px`)
  })
} finally {
  chrome.kill()
  await server.close()
}
if (failed) process.exit(1)
console.log('to-do browser checks: all passed')
