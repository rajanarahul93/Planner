import { StrictMode, useEffect, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Route, Routes } from 'react-router'
import { MotionConfig } from 'motion/react'
import './index.css'
import { AppShell } from './app/AppShell'
import { Logo } from './ui/Logo'
import { NotFound } from './ui/NotFound'
import { ACCOUNT, savedAccount } from './db'
import { useStore, waitForSync, whenSaved } from './store'

// signed in (sync builds only): record changes from the very first one; the cloud code loads later
const account = import.meta.env.VITE_SYNC ? savedAccount() : null
if (account) waitForSync(import('./sync/runner').then((r) => r.start(account)))
// signed in or out in another tab: follow it (after this tab's own saves), so no tab keeps writing to the wrong place
if (import.meta.env.VITE_SYNC) addEventListener('storage', (e) => { if (e.key === ACCOUNT) whenSaved().then(() => location.reload()) })

/** Reduce motion from Settings, on top of the device's own setting: motion's config and a flag the CSS reads. */
function Motion({ children }: { children: ReactNode }) {
  const reduce = useStore((s) => s.settings.motion === 'reduce')
  useEffect(() => { document.documentElement.dataset.motion = reduce ? 'reduce' : 'system' }, [reduce])
  return <MotionConfig reducedMotion={reduce ? 'always' : 'user'} transition={{ type: 'spring', stiffness: 180, damping: 18 }}>{children}</MotionConfig>
}

// Placeholder until phase 6 builds the landing page.
const Landing = () => (
  <main className="grid min-h-dvh place-items-center p-6 text-center">
    <div className="space-y-4">
      <div className="flex justify-center"><Logo size={56} /></div>
      <h1 className="font-display text-4xl">Hearthbloom</h1>
      <Link to="/app" className="inline-block rounded-full bg-accent px-6 py-3 font-semibold text-accent-ink shadow-soft">Open your planner</Link>
    </div>
  </main>
)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Motion>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/app/*" element={<AppShell />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </Motion>
  </StrictMode>,
)
