import { useEffect, useState } from 'react'

interface DataState<T> {
  data: T | null
  loading: boolean
  error: string | null
}

interface CacheEntry {
  state: DataState<unknown>
  promise: Promise<void> | null
  listeners: Set<() => void>
}

const cache = new Map<string, CacheEntry>()
const refreshListeners = new Set<() => void>()
let activeRefreshes = 0

function notifyRefreshListeners() {
  for (const fn of refreshListeners) fn()
}

function getOrCreateEntry(path: string): CacheEntry {
  let entry = cache.get(path)
  if (!entry) {
    entry = {
      state: { data: null, loading: true, error: null },
      promise: null,
      listeners: new Set(),
    }
    cache.set(path, entry)
  }
  return entry
}

function fetchEntry(path: string, entry: CacheEntry, bypassCache = false): Promise<void> {
  if (entry.promise && !bypassCache) return entry.promise

  // Keep existing data visible during a manual background refresh
  if (entry.state.data === null) {
    entry.state = { data: null, loading: true, error: null }
    for (const fn of entry.listeners) fn()
  }

  const p = fetch(path, bypassCache ? { cache: 'no-cache' } : undefined)
    .then(r => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return r.json() as Promise<unknown>
    })
    .then(data => {
      entry.state = { data, loading: false, error: null }
    })
    .catch(err => {
      entry.state = {
        data: entry.state.data,
        loading: false,
        error: String(err),
      }
    })
    .finally(() => {
      entry.promise = null
      for (const fn of entry.listeners) fn()
    })

  entry.promise = p
  return p
}

/** Re-fetch all currently cached JSON endpoints in place (no full page reload). */
export async function refreshAllData(): Promise<void> {
  const entries = [...cache.entries()]
  if (entries.length === 0) return
  activeRefreshes++
  notifyRefreshListeners()
  try {
    await Promise.all(entries.map(([path, entry]) => fetchEntry(path, entry, true)))
  } finally {
    activeRefreshes = Math.max(0, activeRefreshes - 1)
    notifyRefreshListeners()
  }
}

export function useRefreshing(): boolean {
  const [refreshing, setRefreshing] = useState(activeRefreshes > 0)
  useEffect(() => {
    const onChange = () => setRefreshing(activeRefreshes > 0)
    refreshListeners.add(onChange)
    return () => { refreshListeners.delete(onChange) }
  }, [])
  return refreshing
}

export function useData<T>(path: string): DataState<T> {
  const entry = getOrCreateEntry(path)
  const [, setTick] = useState(0)

  useEffect(() => {
    const target = getOrCreateEntry(path)
    const onUpdate = () => setTick(t => t + 1)
    target.listeners.add(onUpdate)

    if (target.state.data === null && target.state.error === null && !target.promise) {
      void fetchEntry(path, target)
    }

    return () => {
      target.listeners.delete(onUpdate)
    }
  }, [path])

  return entry.state as DataState<T>
}
