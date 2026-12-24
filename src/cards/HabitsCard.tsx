import { motion } from 'motion/react'
import { Check, Flame, ListOrdered, Pause, Pencil, Play, Plus, Sprout } from 'lucide-react'
import { HABIT_COLORS, type Habit } from '../lib/habits'
import { Plant } from '../scene/Plant'
import { iconFor } from '../ui/icons'

export interface HabitView { habit: Habit; value: number; p: number; running: boolean; streak: number; label: string; action: string }

const SOFT = { type: 'spring', stiffness: 90, damping: 16 } as const // liquid moves softer than UI

/** Rising liquid with a moving wave edge. Only transform animates. */
function Liquid({ p, color }: { p: number; color: string }) {
  return (
    <motion.div aria-hidden className="absolute inset-0" initial={false} animate={{ y: `${(1 - p) * 100}%` }} transition={SOFT}>
      {/* wave sits inside the top edge, so at 0% the whole liquid is below the tile */}
      <div className="absolute inset-0 top-[9px]" style={{ background: `linear-gradient(180deg, ${color}, color-mix(in srgb, ${color} 80%, #ffffff))` }} />
      <div className="absolute inset-x-0 top-0 h-[10px] overflow-hidden">
        <svg viewBox="0 0 200 10" preserveAspectRatio="none" className="loop absolute h-full w-[200%]" style={{ animation: 'wave 3.5s linear infinite' }}>
          <path d="M0 6 Q25 0 50 6 T100 6 T150 6 T200 6 V10 H0Z" fill={color} />
        </svg>
        <svg viewBox="0 0 200 10" preserveAspectRatio="none" className="loop absolute h-full w-[200%] opacity-50" style={{ animation: 'wave 5.5s linear -2s infinite reverse' }}>
          <path d="M0 5 Q25 10 50 5 T100 5 T150 5 T200 5 V10 H0Z" fill={color} />
        </svg>
      </div>
    </motion.div>
  )
}

function Tile({ v, onTap, onEdit }: { v: HabitView; onTap: () => void; onEdit: () => void }) {
  const { habit: h, p } = v
  const c = HABIT_COLORS[h.color] ?? HABIT_COLORS.sky
  const Icon = iconFor(h.icon)
  const Action = h.type === 'timer' ? (v.running ? Pause : Play) : h.type === 'check' ? Check : Plus
  return (
    <motion.li layout className="relative isolate min-h-[184px] overflow-clip rounded-[24px] shadow-soft" style={{ background: c.tint, color: c.ink }}>
      <Liquid p={p} color={c.fill} />
      <button type="button" onClick={onTap} aria-label={`${h.name}: ${v.label}. ${v.action}`}
        className="relative flex size-full min-h-[184px] flex-col items-start gap-1 rounded-[24px] p-4 text-left transition-transform active:scale-[0.98]">
        <span className="grid size-10 place-items-center rounded-2xl bg-white/60 shadow-sm"><Icon size={20} aria-hidden /></span>
        <span className="mt-auto pr-11 text-[17px] font-semibold leading-tight">{h.name}</span>
        <span className="pr-11 text-[13px] font-medium tabular-nums">{v.label}</span>
        <span className="mt-1 flex w-full items-center justify-between">
          <span className="flex items-center gap-1 text-[13px] font-semibold"><Flame size={14} aria-hidden /> {v.streak}</span>
          <span className={`grid size-8 place-items-center rounded-full ${p >= 1 && h.type !== 'timer' ? 'bg-white/70' : 'bg-white/50'}`}>
            <Action size={16} aria-hidden strokeWidth={2.5} />
          </span>
        </span>
      </button>
      {/* flower grows in the right column, between the edit button and the action button */}
      <Plant p={p} color={h.color} seed={h.id} className="pointer-events-none absolute right-3 bottom-[3.4rem] h-[5.25rem] w-10" />
      {/* 44px touch target; the visible circle stays 32px */}
      <button type="button" onClick={onEdit} aria-label={`Edit ${h.name}`} title="Edit"
        className="group absolute top-1.5 right-1.5 grid size-11 place-items-center rounded-full">
        <span className="grid size-8 place-items-center rounded-full bg-white/50 group-hover:bg-white/80"><Pencil size={14} aria-hidden /></span>
      </button>
    </motion.li>
  )
}

// Registered --m-* vars never fall back, so give the tile plants daylight colours outside the scene.
const PLANT_VARS = { '--m-stem': '#5e9943', '--m-leaf': '#80c05b', '--m-near2': '#b49a78' } as React.CSSProperties

export function HabitsCard({ views, onTap, onEdit, onAdd, onManage }: {
  views: HabitView[]; onTap: (id: string) => void; onEdit: (h: Habit) => void; onAdd: () => void; onManage: () => void
}) {
  return (
    <section aria-labelledby="habits-h" className="rounded-[28px] bg-card p-4 shadow-soft md:p-6" style={PLANT_VARS}>
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 id="habits-h" className="font-serif text-3xl">Habits</h2>
        <div className="flex gap-2">
          <button type="button" onClick={onManage} className="flex h-10 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-ink-soft hover:bg-paper-2">
            <ListOrdered size={17} aria-hidden /> Arrange
          </button>
          <button type="button" onClick={onAdd} className="flex h-10 items-center gap-1.5 rounded-full bg-accent px-4 text-sm font-semibold text-accent-ink shadow-soft">
            <Plus size={17} aria-hidden /> Add
          </button>
        </div>
      </div>
      {views.length === 0 ? (
        <div className="grid place-items-center gap-3 rounded-[24px] border-2 border-dashed border-line px-6 py-10 text-center">
          <Sprout size={32} aria-hidden className="text-accent" />
          <p className="max-w-xs text-ink-soft">No habits yet. Plant one and it will grow in your meadow as you keep it.</p>
          <button type="button" onClick={onAdd} className="rounded-full bg-accent px-5 py-2 font-semibold text-accent-ink">Add a habit</button>
        </div>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3 md:gap-4">
          {views.map((v) => <Tile key={v.habit.id} v={v} onTap={() => onTap(v.habit.id)} onEdit={() => onEdit(v.habit)} />)}
        </ul>
      )}
    </section>
  )
}
