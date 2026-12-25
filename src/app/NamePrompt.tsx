import { useState } from 'react'
import { field, Modal } from '../cards/HabitDialog'
import { useStore } from '../store'

/** First visit: ask what to call you. "Not now" keeps the plain greeting and doesn't ask again; Settings can change it. */
export function NamePrompt() {
  const ready = useStore((s) => s.ready)
  const { name, asked } = useStore((s) => s.settings)
  const setSettings = useStore((s) => s.setSettings)
  const [draft, setDraft] = useState('')
  if (!ready || name || asked) return null
  return (
    <Modal title="Welcome to Hearthbloom" onClose={() => setSettings({ asked: true })}>
      <form method="dialog" onSubmit={() => setSettings({ name: draft.trim().slice(0, 40), asked: true })}>
        <label htmlFor="your-name" className="block font-semibold">What should we call you?</label>
        <p className="text-sm text-ink-soft">Just for the greeting on Today. It stays on this device, and you can change it in Settings.</p>
        <input id="your-name" autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={40} autoComplete="given-name" className={`${field} mt-3`} placeholder="Your name" />
        <div className="mt-4 flex justify-end gap-2">
          <button type="submit" formNoValidate value="skip" onClick={(e) => { e.preventDefault(); setSettings({ asked: true }) }} className="h-12 rounded-full px-4 font-semibold text-ink-soft hover:bg-paper-2">Not now</button>
          <button type="submit" disabled={!draft.trim()} className="h-12 rounded-full bg-accent px-5 font-semibold text-accent-ink shadow-soft disabled:opacity-50">Save</button>
        </div>
      </form>
    </Modal>
  )
}
