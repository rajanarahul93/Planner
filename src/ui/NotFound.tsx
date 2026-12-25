import { Link } from 'react-router'
import { Sprout } from 'lucide-react'

export function NotFound() {
  return (
    <main className="mx-auto grid max-w-md place-items-center gap-3 px-6 py-20 text-center">
      <span className="grid size-16 place-items-center rounded-full bg-paper-2"><Sprout size={30} aria-hidden className="text-accent" /></span>
      <h1 className="font-display text-4xl">Page not found</h1>
      <p className="text-ink-soft">Nothing grows at this address. It may have moved, or the link has a typo.</p>
      <Link to="/app" className="mt-2 inline-flex h-12 items-center rounded-full bg-accent px-6 font-semibold text-accent-ink shadow-soft">Go to Today</Link>
    </main>
  )
}
