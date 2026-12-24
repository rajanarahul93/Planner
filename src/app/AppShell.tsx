import { lazy, Suspense, useEffect, useLayoutEffect } from 'react'
import { NavLink, Route, Routes, useLocation, useNavigationType } from 'react-router'
import { LibraryBig, Sparkles, Sun, Wallet } from 'lucide-react'
import { useStore } from '../store'
import { Logo } from '../ui/Logo'
import { Toast } from '../ui/Toast'
import { Today } from './Today'

const LibraryPage = lazy(() => import('../library/LibraryPage'))
const MoneyPage = lazy(() => import('../money/MoneyPage'))
const VisionPage = lazy(() => import('../vision/VisionPage'))

// Rail items appear as their pages are built (calendar, journal… arrive in phase 4).
const NAV = [
  { to: '/app', label: 'Today', icon: Sun },
  { to: '/app/library', label: 'Library', icon: LibraryBig },
  { to: '/app/money', label: 'Money', icon: Wallet },
  { to: '/app/vision', label: 'Vision', icon: Sparkles },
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
const Loading = () => <div className="h-[340px] animate-pulse rounded-[28px] bg-paper-2" aria-label="Loading" />

export function AppShell() {
  const load = useStore((s) => s.load)
  const ready = useStore((s) => s.ready)
  const undo = useStore((s) => s.undo)
  useScrollMemory(ready)

  useEffect(() => { load() }, [load])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing) {
        e.preventDefault()
        undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo])

  return (
    <div className="paper-grain min-h-dvh md:pl-20">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-3 focus:py-2">Skip to content</a>
      <nav aria-label="Main" className="fixed z-30 flex bg-card/90 backdrop-blur-md max-md:inset-x-0 max-md:bottom-0 max-md:justify-around max-md:border-t max-md:border-line max-md:pb-[env(safe-area-inset-bottom)] md:inset-y-3 md:left-3 md:w-14 md:flex-col md:items-center md:gap-2 md:rounded-[22px] md:py-3 md:shadow-soft">
        <div className="mb-3 max-md:hidden"><Logo size={34} /></div>
        {NAV.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} end={to === '/app'} title={label} className={({ isActive }) =>
            `grid place-items-center rounded-2xl px-4 py-2 text-ink-soft transition-colors md:size-11 md:p-0 ${isActive ? 'bg-paper-2 text-ink' : 'hover:bg-paper-2/60'}`}>
            <Icon size={22} aria-hidden />
            <span className="text-[11px] font-medium md:sr-only">{label}</span>
          </NavLink>
        ))}
      </nav>
      <main id="main" className="mx-auto max-w-[1400px] px-3 pt-3 pb-24 md:px-6 md:pt-4 md:pb-10">
        {ready ? (
          <Suspense fallback={<Loading />}>
            <Routes>
              <Route index element={<Today />} />
              <Route path="library" element={<LibraryPage />} />
              <Route path="money" element={<MoneyPage />} />
              <Route path="vision" element={<VisionPage />} />
            </Routes>
          </Suspense>
        ) : <Loading />}
      </main>
      <Toast />
    </div>
  )
}
