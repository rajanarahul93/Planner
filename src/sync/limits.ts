// The longest text and the most items a row may hold, per table and field. firestore.rules uses exactly
// these numbers (limits.test.ts checks), and importing a backup refuses anything longer, so every row
// a device can hold can sync. Each is the app's own limit: the editor's, or the importer's where it
// already accepted more (names 200, book titles 500). The journal's is the one new, lower limit: a page
// is typed up to 20,000 characters, and a page merged from two devices may grow to 100,000 (at most
// 400 KB, well inside Firestore's 1 MiB document). Lists and maps are limited by how many items they hold.
export const LIMITS = {
  key: 200,
  /** fields a row may carry edit times for */
  fields: 40,
  habits: { name: 200, icon: 40, color: 40, unit: 16 },
  /** n: devices adding to one count, s: timer sessions in one day */
  entries: { habitId: 200, n: 50, s: 500 },
  moods: { note: 80 },
  books: { title: 500, author: 60 },
  expenses: { label: 40, category: 40 },
  vision: { title: 50, step: 80, art: 40, photoId: 200 },
  plans: { title: 80, note: 500, goalId: 200, stepId: 200, nextId: 200 },
  notes: { text: 4000 },
  journal: { text: 100_000, good: 3 },
  goals: { title: 80, steps: 30, visionId: 200 },
  resets: { well: 2000, next: 2000 },
  prefs: { chips: 8 },
  settings: { name: 40 },
  /** the smaller photo copy, in bytes */
  photo: 1_000_000,
} as const

/** The journal editor's limit, and where it starts saying how much room is left. */
export const JOURNAL_TYPED = 20_000
export const JOURNAL_WARN = 18_000
