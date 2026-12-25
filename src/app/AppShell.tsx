import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { NotFound } from '../ui/NotFound'
import { page } from '../ui/NewVersion'
import { NavLink, Route, Routes, useLocation, useNavigate, useNavigationType } from 'react-router'
import { OPEN_CAPTURE } from '../capture/QuickCapture'
import { CalendarDays, Ellipsis, ListTodo, Flag, NotebookPen, Settings as SettingsIcon, StickyNote, Sunrise, TreeDeciduous, LibraryBig, Sparkles, Sun, Wallet, type LucideIcon } from 'lucide-react'
import { useStore } from '../store'
import { Logo } from '../ui/Logo'
import { Toast } from '../ui/Toast'
import { Today } from './Today'

const LibraryPage = page(() => import('../library/LibraryPage'))
const MoneyPage = page(() => import('../money/MoneyPage'))
const VisionPage = page(() => import('../vision/VisionPage'))
const CalendarPage = page(() => import('../calendar/CalendarPage'))
const JournalPage = page(() => import('../journal/JournalPage'))
const GoalsPage = page(() => import('../goals/GoalsPage'))
const NotesPage = page(() => import('../notes/NotesPage'))
const ResetPage = page(() => import('../reset/ResetPage'))
const YearPage = page(() => import('../year/YearPage'))
const SettingsPage = page(() => import('../settings/SettingsPage'))
const TasksPage = page(() => import('../tasks/TasksPage'))

// Every page that exists, in rail order. `tab` ranks the first four for the phone tab bar; the rest go under More.
const NAV: { to: string; label: string; icon: LucideIcon; tab?: number }[] = [
  { to: '/app', label: 'Today', icon: Sun, tab: 1 },
  { to: '/app/calendar', label: 'Calendar', icon: CalendarDays, tab: 2 },
  { to: '/app/tasks', label: 'To-do', icon: ListTodo },
  { to: '/app/journal', label: 'Journal', icon: NotebookPen, tab: 3 },
  { to: '/app/library', label: 'Library', icon: LibraryBig },
  { to: '/app/money', label: 'Money', icon: Wallet, tab: 4 },
  { to: '/app/vision', label: 'Vision', icon: Sparkles },
  { to: '/app/goals', label: 'Goals', icon: Flag },
  { to: '/app/notes', label: 'Notes', icon: StickyNote },
  { to: '/app/year', label: 'Year', icon: TreeDeciduous },
  { to: '/app/reset', label: 'Weekly reset', icon: Sunrise },
  { to: '/app/settings', label: 'Settings', icon: SettingsIcon },
]
// Where each history entry was scrolled to, so Back and Forward return there.
const scrolled = new Map<string, number>()
function useScrollMemory(ready: boolean) {
  const { key, hash } = useLocation()
  const type = useNavigationType()
  // a layout effect, so the old page's listener is gone before the new page scrolls (that scroll must not overwrite it)
  useLayoutEffect(() => {
    history.scrollRestoration = 'manual'
    const save = () => scrolled.set(key, scrollY)
    addEventListener('scroll', save, { passive: true })
    return () => removeEventListener('scroll', save)
  }, [key])
  useLayoutEffect(() => {
    if (!ready) return
    const y = type === 'POP' ? scrolled.get(key) ?? 0 : 0
    const target = hash ? () => document.getElementById(hash.slice(1)) : null
    // lazy pages render a beat later: keep trying for a second until the page is tall enough (or the anchor exists)
    let tries = 0, raf = 0
    const go = () => {
      const el = target?.()
      if (el) return el.scrollIntoView()
      scrollTo(0, y)
      if ((Math.abs(scrollY - y) > 1 || target) && tries++ < 60) raf = requestAnimationFrame(go)
    }
    go()
    return () => cancelAnimationFrame(raf)
  }, [key, ready]) // eslint-disable-line react-hooks/exhaustive-deps
}
const ranked = [...NAV].sort((a, b) => (a.tab ?? 99) - (b.tab ?? 99))
const TABS = NAV.length <= 4 ? NAV : NAV.filter((n) => ranked.indexOf(n) < 4)
const MORE = NAV.filter((n) => !TABS.includes(n))

const link = (wide: boolean) => ({ isActive }: { isActive: boolean }) =>
  `grid place-items-center rounded-2xl text-ink-soft transition-colors ${wide ? 'size-11' : 'min-h-11 px-3 py-1.5'} ${isActive ? 'bg-paper-2 text-ink' : 'hover:bg-paper-2/60'}`

/** Phones: pages past the first four, in a small menu above the tab bar. */
function MoreMenu() {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => setOpen(false), [pathname])
  useEffect(() => {
    if (!open) return
    const off = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); ref.current?.querySelector('button')?.focus() } }
    addEventListener('pointerdown', off); addEventListener('keydown', esc)
    return () => { removeEventListener('pointerdown', off); removeEventListener('keydown', esc) }
  }, [open])
  const here = MORE.some((n) => pathname.startsWith(n.to))
  return (
    <div ref={ref} className="relative">
      <button type="button" data-fly="more" aria-expanded={open} aria-controls="more-menu" onClick={() => setOpen(!open)}
        className={`grid min-h-11 place-items-center rounded-2xl px-3 py-1.5 text-ink-soft ${here || open ? 'bg-paper-2 text-ink' : ''}`}>
        <Ellipsis size={22} aria-hidden /><span className="text-[11px] font-medium">More</span>
      </button>
      {open && (
        <ul id="more-menu" className="absolute right-0 bottom-full mb-2 w-48 rounded-2xl bg-card p-1.5 shadow-lift">
          {MORE.map(({ to, label, icon: Icon }) => (
            <li key={to}><NavLink to={to} className={({ isActive }) => `flex min-h-11 items-center gap-3 rounded-xl px-3 font-medium ${isActive ? 'bg-paper-2' : 'hover:bg-paper-2/60'}`}><Icon size={20} aria-hidden /> {label}</NavLink></li>
          ))}
        </ul>
      )}
    </div>
  )
}

const Loading = () => <div className="h-[340px] animate-pulse rounded-[28px] bg-paper-2" aria-label="Loading" />

export function AppShell() {
  const load = useStore((s) => s.load)
  const ready = useStore((s) => s.ready)
  const undo = useStore((s) => s.undo)
  useScrollMemory(ready)

  const navigate = useNavigate()
  const { pathname } = useLocation()
  useEffect(() => { load() }, [load])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (pathname !== '/app') navigate('/app')
        setTimeout(() => dispatchEvent(new Event(OPEN_CAPTURE)), pathname === '/app' ? 0 : 120)
        return
      }
      const typing = e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing) {
        e.preventDefault()
        undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, navigate, pathname])

  return (
    <div className="paper-grain min-h-dvh md:pl-20">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-3 focus:py-2">Skip to content</a>
      {/* desktop: the rail holds every page */}
      <nav aria-label="Main" className="fixed inset-y-3 left-3 z-30 flex w-14 flex-col items-center gap-2 overflow-y-auto rounded-[22px] bg-card/90 py-3 shadow-soft backdrop-blur-md max-md:hidden">
        <div className="mb-3"><Logo size={34} /></div>
        {NAV.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} end={to === '/app'} title={label} className={link(true)} data-fly={label.toLowerCase()}>
            <Icon size={22} aria-hidden /><span className="sr-only">{label}</span>
          </NavLink>
        ))}
      </nav>
      {/* phones: four tabs and More */}
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 flex justify-around border-t border-line bg-card/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden">
        {TABS.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} end={to === '/app'} className={link(false)} data-fly={label.toLowerCase()}>
            <Icon size={22} aria-hidden /><span className="text-[11px] font-medium">{label}</span>
          </NavLink>
        ))}
        {MORE.length > 0 && <MoreMenu />}
      </nav>
      <main id="main" className="mx-auto max-w-[1400px] px-3 pt-3 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:px-6 md:pt-4 md:pb-10">
        {ready ? (
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route index element={<Today />} />
              <Route path="library" element={<LibraryPage />} />
              <Route path="money" element={<MoneyPage />} />
              <Route path="vision" element={<VisionPage />} />
              <Route path="calendar" element={<CalendarPage />} />
              <Route path="journal" element={<JournalPage />} />
              <Route path="goals" element={<GoalsPage />} />
              <Route path="notes" element={<NotesPage />} />
              <Route path="reset" element={<ResetPage />} />
              <Route path="year" element={<YearPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="tasks" element={<TasksPage />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        ) : <Loading />}
      </main>
      <Toast />
    </div>
  )
}
