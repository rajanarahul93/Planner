import { Link } from 'react-router'
import { Sunrise, X } from 'lucide-react'
import { parseDay } from '../lib/day'
import { useToday } from '../lib/hooks'
import { weekStart } from '../lib/plans'
import { pref, useStore } from '../store'

/** Sundays on Today: a small, dismissable nudge to do the weekly reset (or finish one in progress). */
export function ResetPrompt() {
  const today = useToday()
  const week = weekStart(today)
  const row = useStore((s) => s.resets[week])
  const hidden = useStore((s) => pref(s, `resetHidden:${week}`, false))
  const dismiss = useStore((s) => s.dismissReset)
  if (parseDay(today).getDay() !== 0 || row?.done || hidden) return null
  return (
    <aside aria-label="Weekly reset" className="flex items-center gap-2 rounded-[22px] bg-[linear-gradient(100deg,#fdf0da,#f8e2d6)] py-1.5 pr-1.5 pl-4 shadow-soft">
      <Sunrise size={20} aria-hidden className="shrink-0 text-accent" />
      <p className="min-w-0 flex-1 text-[15px] leading-snug"><span className="font-semibold">It's Sunday.</span> <span className="text-ink-soft">{row ? 'Your reset is waiting where you left it.' : 'Ten quiet minutes to look back and plan?'}</span></p>
      <Link to="/app/reset" className="flex h-11 shrink-0 items-center rounded-full bg-accent px-4 font-semibold text-accent-ink">{row ? 'Resume' : 'Start'}</Link>
      <button onClick={() => dismiss(week)} aria-label="Not this week" className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-white/60"><X size={18} aria-hidden /></button>
    </aside>
  )
}
