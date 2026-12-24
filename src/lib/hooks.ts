import { useEffect, useState, type RefObject } from 'react'
import { dayKey, nextMidnight } from './day'

/** True while the tab is visible. */
export const usePageVisible = () => {
  const [v, setV] = useState(() => typeof document === 'undefined' || !document.hidden)
  useEffect(() => {
    const on = () => setV(!document.hidden)
    document.addEventListener('visibilitychange', on)
    return () => document.removeEventListener('visibilitychange', on)
  }, [])
  return v
}

/** True while the element is on screen and the tab is visible: used to pause idle loops. */
export const useActive = (ref: RefObject<Element | null>) => {
  const visible = usePageVisible()
  const [onScreen, setOnScreen] = useState(true)
  useEffect(() => {
    if (!ref.current) return
    const io = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting))
    io.observe(ref.current)
    return () => io.disconnect()
  }, [ref])
  return visible && onScreen
}

/** Current time, re-read every `ms` while visible and on wake (timers derive from timestamps, so nothing is lost). */
export const useNow = (ms: number, enabled = true) => {
  const [now, setNow] = useState(Date.now)
  const visible = usePageVisible()
  useEffect(() => {
    if (!enabled || !visible) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), ms)
    return () => clearInterval(id)
  }, [ms, enabled, visible])
  return now
}

/** Today's local day key; flips at local midnight, and re-checks on wake in case the laptop slept through it. */
export const useToday = () => {
  const [today, setToday] = useState(() => dayKey())
  const visible = usePageVisible()
  useEffect(() => {
    if (visible) setToday(dayKey())
    const id = setTimeout(() => setToday(dayKey()), nextMidnight(Date.now()) - Date.now() + 50)
    return () => clearTimeout(id)
  }, [today, visible])
  return today
}

/** True while the media query matches (e.g. phone widths). */
export const useMedia = (query: string) => {
  const [m, setM] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(query).matches)
  useEffect(() => {
    const mq = matchMedia(query)
    const on = () => setM(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return m
}
