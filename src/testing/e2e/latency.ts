import { useCallback, useSyncExternalStore } from 'react'

/**
 * `localStorage['e2e-latency'] = '400'` answers like a slow network: each read
 * stays pending for 400 to 1200 ms and each write takes 400 ms, so loading
 * states and the jumps between them show. A read's delay depends only on its
 * name, so a run is repeatable; `'400:1'` (any number) deals the delays out
 * differently, so the reads land in another order. Off by default.
 */
const setting =
  typeof localStorage === 'undefined'
    ? null
    : localStorage.getItem('e2e-latency')
const [base = 0, order = 0] = setting?.split(':').map(Number) ?? []

function delayFor(name: string) {
  let hash = order
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return base * (1 + (hash % 5) / 2)
}

// Like Convex, a result stays while something is subscribed to it and is
// fetched again afterwards.
type Read = { listeners: Set<() => void>; arrived: boolean }
const reads = new Map<string, Read>()

export function useArrived(name: string, args: unknown) {
  const key =
    base > 0 && args !== 'skip' ? `${name}:${JSON.stringify(args)}` : null
  const subscribe = useCallback(
    (listener: () => void) => {
      if (key === null) return () => {}
      const read: Read = reads.get(key) ?? {
        listeners: new Set(),
        arrived: false,
      }
      if (!reads.has(key)) {
        reads.set(key, read)
        setTimeout(() => {
          read.arrived = true
          for (const notify of read.listeners) notify()
        }, delayFor(name))
      }
      read.listeners.add(listener)
      return () => {
        read.listeners.delete(listener)
        // A resubscription in the same commit keeps the result.
        queueMicrotask(() => {
          if (read.listeners.size === 0 && reads.get(key) === read)
            reads.delete(key)
        })
      }
    },
    [key, name],
  )
  return useSyncExternalStore(
    subscribe,
    () => key === null || reads.get(key)?.arrived === true,
    () => key === null,
  )
}

/** A one-off read's delay, the same as a subscribed read of that name. */
export function queryLatency(name: string) {
  return base > 0
    ? new Promise<void>((resolve) => setTimeout(resolve, delayFor(name)))
    : undefined
}

export function mutationLatency() {
  return base > 0
    ? new Promise<void>((resolve) => setTimeout(resolve, base))
    : undefined
}
