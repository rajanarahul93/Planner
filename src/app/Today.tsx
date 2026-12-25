import { useState } from 'react'
import { dayStreak, formatValue, habitStreak, progress, valueOn, xpOn, type Habit } from '../lib/habits'
import { useNow, useToday } from '../lib/hooks'
import { useStore } from '../store'
import { Meadow } from '../scene/Meadow'
import { timeFromClock } from '../scene/palette'
import { HabitsCard, type HabitView } from '../cards/HabitsCard'
import { HabitDialog, ManageDialog } from '../cards/HabitDialog'
import { WaterCard } from '../cards/WaterCard'
import { BreatheCard, MoodCard, SleepCard } from '../cards/DayCards'
import { LibraryCard } from '../library/Library'
import { MoneyCard } from '../money/Money'
import { VisionCard } from '../vision/Vision'
import { QuickCapture } from '../capture/QuickCapture'
import { ResetPrompt } from '../reset/ResetPrompt'
import { NamePrompt } from './NamePrompt'
import { TodoCard } from '../tasks/Tasks'

const actionText = (h: Habit, p: number, running: boolean) =>
  h.type === 'check' ? (p >= 1 ? 'Press to mark not done' : 'Press to mark done')
    : h.type === 'count' ? 'Press to add 1'
    : running ? 'Press to pause the timer' : 'Press to start the timer'

export function Today() {
  const { habits: all, entries, timers, settings, tap, setSettings } = useStore()
  const today = useToday()
  const anyRunning = Object.keys(timers).length > 0
  const now = useNow(anyRunning ? 1000 : 60_000)
  const [editing, setEditing] = useState<Habit | 'new' | null>(null)
  const [managing, setManaging] = useState(false)

  const habits = all.filter((h) => !h.archived)
  const views: HabitView[] = habits.map((h) => {
    const value = valueOn(h, today, entries, timers, now)
    const p = progress(h, value)
    const running = timers[h.id] != null
    return {
      habit: h, value, p, running,
      streak: habitStreak(h, today, entries, timers, now),
      label: formatValue(h, value) + (running ? ' · running' : ''),
      action: actionText(h, p, running),
    }
  })

  const time = settings.time === 'auto' ? timeFromClock(new Date(now)) : settings.time
  const hour = new Date(now).getHours()
  const greeting = `Good ${hour < 5 ? 'evening' : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'}${settings.name ? `, ${settings.name}` : ''}`
  const date = new Date(now).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

  return (
    <div className="space-y-3 md:space-y-6">
      <Meadow
        time={time} timeSetting={settings.time} onTimeSetting={(t) => setSettings({ time: t })}
        greeting={greeting} date={date}
        done={views.filter((x) => x.p >= 1).length} total={views.length}
        streak={dayStreak(habits, today, entries, timers, now)} xp={xpOn(habits, today, entries, timers, now)}
        plants={views.map((x) => ({ id: x.habit.id, name: x.habit.name, color: x.habit.color, p: x.p, label: x.label, action: x.action }))}
        onPlant={(id) => tap(id)} onAdd={() => setEditing('new')}
      />
      <NamePrompt />
      <ResetPrompt />
      <QuickCapture />
      <TodoCard />
      <div className="grid grid-cols-1 gap-4 md:gap-6">
        <HabitsCard views={views} onTap={(id) => tap(id)} onEdit={setEditing} onAdd={() => setEditing('new')} onManage={() => setManaging(true)} />
      </div>
      {/* desktop: water fills two rows on the left; mood across the top right, sleep and breathe under it */}
      <div className="grid grid-cols-2 gap-3 md:gap-6 xl:grid-cols-4">
        <WaterCard time={time} />
        <MoodCard />
        <SleepCard />
        <BreatheCard />
      </div>
      {/* library across two columns, money and vision beside it */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-6 xl:grid-cols-4">
        <LibraryCard />
        <MoneyCard />
        <VisionCard />
      </div>
      {editing && <HabitDialog habit={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {managing && <ManageDialog onClose={() => setManaging(false)} onEdit={(h) => { setManaging(false); setEditing(h) }} />}
    </div>
  )
}
