import { Apple, BookOpen, Dumbbell, Flower2, Footprints, GlassWater, Heart, Leaf, Moon, Music, NotebookPen, PersonStanding, type LucideIcon } from 'lucide-react'

export const HABIT_ICONS: Record<string, { Icon: LucideIcon; label: string }> = {
  'glass-water': { Icon: GlassWater, label: 'Water' },
  'book-open': { Icon: BookOpen, label: 'Book' },
  flower: { Icon: Flower2, label: 'Flower' },
  'person-standing': { Icon: PersonStanding, label: 'Body' },
  'notebook-pen': { Icon: NotebookPen, label: 'Notebook' },
  dumbbell: { Icon: Dumbbell, label: 'Exercise' },
  footprints: { Icon: Footprints, label: 'Walk' },
  apple: { Icon: Apple, label: 'Food' },
  moon: { Icon: Moon, label: 'Sleep' },
  music: { Icon: Music, label: 'Music' },
  leaf: { Icon: Leaf, label: 'Nature' },
  heart: { Icon: Heart, label: 'Heart' },
}
export const iconFor = (k: string) => (HABIT_ICONS[k] ?? HABIT_ICONS.leaf).Icon
