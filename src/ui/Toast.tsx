import { useEffect } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { Undo2 } from 'lucide-react'
import { useStore } from '../store'

/** Last action with an Undo button. Ctrl/Cmd+Z works too, and the undo stack outlives the toast. */
export function Toast() {
  const toast = useStore((s) => s.toast)
  const undo = useStore((s) => s.undo)
  const dismiss = useStore((s) => s.dismissToast)
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(dismiss, 6000)
    return () => clearTimeout(id)
  }, [toast, dismiss])

  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-40 flex justify-center px-4 md:bottom-6">
      <AnimatePresence mode="popLayout">
        {toast && (
          <motion.div key={toast.id} initial={{ opacity: 0, y: 16, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8 }}
            className="pointer-events-auto flex items-center gap-3 rounded-full bg-ink py-2 pr-2 pl-5 text-sm text-paper shadow-lift">
            <span>{toast.label}</span>
            {toast.undoable && (
              <button onClick={undo} className="flex items-center gap-1.5 rounded-full bg-paper/15 px-3 py-1.5 font-semibold hover:bg-paper/25">
                <Undo2 size={15} aria-hidden /> Undo
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
