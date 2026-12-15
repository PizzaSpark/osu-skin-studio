import { useEffect, useRef, useState } from 'react'

/**
 * Eases a 0..1 progress value toward its target every frame so bars glide instead of jumping.
 * Never moves backwards and never leaves 0..1.
 */
export function useSmooth(target: number, speed = 10): number {
  const [v, setV] = useState(0)
  const goal = useRef(0)
  goal.current = Math.max(goal.current, Math.min(1, Math.max(0, target)))
  useEffect(() => {
    let cur = 0
    let raf = 0
    let last: number | null = null
    const tick = (now: number) => {
      const dt = last === null ? 0 : Math.min(0.05, Math.max(0, (now - last) / 1000))
      last = now
      const g = goal.current
      if (cur < g) {
        cur = g - cur < 0.002 ? g : cur + (g - cur) * Math.min(1, dt * speed)
        setV(cur)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [speed])
  return v
}
