import { lazy, useEffect, useState, type ComponentType } from 'react'
import { RefreshCw } from 'lucide-react'
import { whenSaved } from '../store'

/**
 * Shown in place of a page whose file couldn't be loaded: after a deploy, an old tab asks for page files
 * that no longer exist. It never reloads by itself, so it can't loop; Reload first lets every save finish.
 */
export function NewVersion() {
  const [online, setOnline] = useState(navigator.onLine)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const on = () => setOnline(navigator.onLine)
    addEventListener('online', on); addEventListener('offline', on)
    return () => { removeEventListener('online', on); removeEventListener('offline', on) }
  }, [])
  const reload = async () => {
    setBusy(true)
    ;(document.activeElement as HTMLElement | null)?.blur() // fields that save when you leave them
    await whenSaved()
    location.reload()
  }
  return (
    <section role="alert" aria-labelledby="new-version-h" className="mx-auto mt-6 max-w-lg rounded-[28px] bg-card p-6 text-center shadow-soft">
      <h1 id="new-version-h" className="font-serif text-3xl">{online ? 'A new version is ready' : "You're offline"}</h1>
      <p className="mt-2 text-ink-soft">
        {online ? 'Hearthbloom was updated while this tab was open. Reload to get this page. Everything you saved stays.'
          : "This page hasn't been downloaded yet. It will open once you're back online. Everything you saved stays."}
      </p>
      <button onClick={reload} disabled={busy} className="mx-auto mt-4 flex h-12 items-center gap-2 rounded-full bg-accent px-6 font-semibold text-accent-ink shadow-soft disabled:opacity-60">
        <RefreshCw size={18} aria-hidden /> {busy ? 'Saving…' : online ? 'Reload' : 'Try again'}
      </button>
    </section>
  )
}

/** A lazily loaded page that shows NewVersion, instead of a blank screen, if its file can't be fetched. */
export const page = (load: () => Promise<{ default: ComponentType }>) =>
  lazy(() => load().catch((e) => { console.error(e); return { default: NewVersion } }))
