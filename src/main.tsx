import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Route, Routes } from 'react-router'
import { MotionConfig } from 'motion/react'
import './index.css'
import { AppShell } from './app/AppShell'
import { Logo } from './ui/Logo'
import { NotFound } from './ui/NotFound'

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
    <MotionConfig reducedMotion="user" transition={{ type: 'spring', stiffness: 180, damping: 18 }}>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/app/*" element={<AppShell />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </MotionConfig>
  </StrictMode>,
)
