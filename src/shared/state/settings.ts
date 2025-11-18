import { useSyncExternalStore } from 'react'
import { supabase } from '@/shared/supabase/client'

export type GlassLevel = 'veryLow' | 'low' | 'medium' | 'high' | 'veryHigh'

export type NotificationKey =
  | 'dailyDigest'
  | 'weeklyDigest'
  | 'lowStock'
  | 'purchaseDeliveries'
  | 'invoiceReminders'
  | 'cashAlerts'
  | 'copilotSuggestions'
  | 'teamApprovals'

export type NotificationPreferences = Record<NotificationKey, boolean>

const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  dailyDigest: true,
  weeklyDigest: false,
  lowStock: true,
  purchaseDeliveries: true,
  invoiceReminders: true,
  cashAlerts: true,
  copilotSuggestions: false,
  teamApprovals: true,
}

const NOTIFICATION_KEYS = Object.keys(DEFAULT_NOTIFICATION_PREFERENCES) as NotificationKey[]

export const DEFAULT_WALLPAPER = 'https://images.unsplash.com/photo-1470770841072-f978cf4d019e?q=80&w=2069&auto=format&fit=crop'

type Settings = {
  glass: GlassLevel
  wallpaper: string
  customWallpapers: string[]
  avatarUrl: string | null
  notifications: NotificationPreferences
}

type WallpaperRow = {
  id: string
  image_url: string
  is_current: boolean
  label: string | null
}

const STORAGE_KEY = 'app_settings'
const DEFAULT: Settings = {
  glass: 'medium',
  wallpaper: DEFAULT_WALLPAPER,
  customWallpapers: [],
  avatarUrl: null,
  notifications: { ...DEFAULT_NOTIFICATION_PREFERENCES },
}

function parseNotificationPreferences(value: unknown): NotificationPreferences {
  const next: NotificationPreferences = { ...DEFAULT_NOTIFICATION_PREFERENCES }
  if (value && typeof value === 'object') {
    for (const key of NOTIFICATION_KEYS) {
      const candidate = (value as Record<string, unknown>)[key]
      if (typeof candidate === 'boolean') next[key] = candidate
    }
  }
  return next
}

const uniqueList = (values: string[]): string[] => Array.from(new Set(values.filter(Boolean)))

function load(): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT
    const parsed = JSON.parse(raw)
    if (parsed && (
      parsed.glass === 'veryLow' ||
      parsed.glass === 'low' ||
      parsed.glass === 'medium' ||
      parsed.glass === 'high' ||
      parsed.glass === 'veryHigh'
    )) {
      return {
        glass: parsed.glass,
        wallpaper: typeof parsed.wallpaper === 'string' ? parsed.wallpaper : DEFAULT_WALLPAPER,
        customWallpapers: Array.isArray(parsed.customWallpapers) ? parsed.customWallpapers.filter((s: any) => typeof s === 'string') : [],
        avatarUrl: typeof parsed.avatarUrl === 'string' ? parsed.avatarUrl : null,
        notifications: parseNotificationPreferences(parsed.notifications),
      }
    }
  } catch {}
  return { ...DEFAULT, notifications: { ...DEFAULT_NOTIFICATION_PREFERENCES } }
}

let state: Settings = DEFAULT
let remoteWallpapers: WallpaperRow[] = []
let remoteSyncAvailable = false
// lazy init at first import in browser
if (typeof window !== 'undefined') {
  state = load()
  void refreshWallpapersFromSupabase({ emitChange: false }).then(() => emit())
}

const listeners = new Set<() => void>()

function emit() {
  for (const l of [...listeners]) l()
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {}
}

async function refreshWallpapersFromSupabase({ emitChange = true }: { emitChange?: boolean } = {}) {
  if (typeof window === 'undefined') return
  try {
    const { data, error } = await supabase
      .from('wallpapers')
      .select('id,image_url,is_current,label')
      .order('created_at', { ascending: true })

    if (error) throw error
    remoteSyncAvailable = true

    remoteWallpapers = (data ?? []) as WallpaperRow[]
    const remoteCustom = uniqueList(remoteWallpapers.map((row) => row.image_url))
    const active = remoteWallpapers.find((row) => row.is_current)?.image_url
    const nextWallpaper = active ?? state.wallpaper ?? DEFAULT_WALLPAPER
    const nextCustom = remoteCustom.length ? remoteCustom : uniqueList(state.customWallpapers)

    state = {
      ...state,
      wallpaper: nextWallpaper,
      customWallpapers: nextCustom,
    }
    persist()
    if (emitChange) emit()
  } catch (error) {
    console.error('[Settings] Failed to sync wallpapers from Supabase', error)
    remoteSyncAvailable = false
  }
}

async function updateRemoteSelection(src: string) {
  if (!remoteSyncAvailable) return
  try {
    // First, find the matching wallpaper
    const match = remoteWallpapers.find((row) => row.image_url === src)
    if (match) {
      // Update all wallpapers to not current, then set the selected one to current
      // Using .neq with a non-existent ID to match all rows (workaround for bulk update with RLS)
      await supabase
        .from('wallpapers')
        .update({ is_current: false })
        .neq('id', '00000000-0000-0000-0000-000000000000')

      // Set the selected wallpaper as current
      const { error } = await supabase
        .from('wallpapers')
        .update({ is_current: true })
        .eq('id', match.id)

      if (error) throw error
    }
  } catch (error) {
    console.error('[Settings] Failed to update wallpaper selection in Supabase', error)
  } finally {
    void refreshWallpapersFromSupabase()
  }
}

export function getSettings(): Settings {
  return state
}

export function setGlass(level: GlassLevel) {
  state = { ...state, glass: level }
  persist()
  emit()
}

export function setWallpaper(src: string) {
  state = { ...state, wallpaper: src }
  persist()
  emit()
  if (typeof window === 'undefined') return
  void updateRemoteSelection(src)
}

export async function addWallpaper(src: string, options?: { skipRemote?: boolean }) {
  const list = uniqueList(state.customWallpapers || [])
  const nextList = uniqueList([...list, src])
  state = { ...state, customWallpapers: nextList, wallpaper: src }
  persist()
  emit()
  if (typeof window === 'undefined') return
  if (options?.skipRemote) return

  try {
    if (!remoteSyncAvailable) {
      await refreshWallpapersFromSupabase({ emitChange: false })
    }

    // Update all wallpapers to not current
    // Using .neq with a non-existent ID to match all rows (workaround for bulk update with RLS)
    await supabase
      .from('wallpapers')
      .update({ is_current: false })
      .neq('id', '00000000-0000-0000-0000-000000000000')

    const existing = remoteWallpapers.find((row) => row.image_url === src)
    if (existing) {
      // If wallpaper already exists, just mark it as current
      const { error } = await supabase
        .from('wallpapers')
        .update({ is_current: true })
        .eq('id', existing.id)
      if (error) throw error
    } else {
      // Insert new wallpaper as current
      const { data, error } = await supabase
        .from('wallpapers')
        .insert({ image_url: src, is_current: true })
        .select('id,image_url,is_current,label')
        .single()
      if (error) throw error
      if (data) {
        const row = data as WallpaperRow
        remoteWallpapers = [...remoteWallpapers.filter((entry) => entry.id !== row.id), row]
      }
    }
  } catch (error) {
    console.error('[Settings] Failed to add wallpaper in Supabase', error)
  } finally {
    await refreshWallpapersFromSupabase()
  }
}

export function setAvatar(url: string | null) {
  state = { ...state, avatarUrl: url }
  persist()
  emit()
}

export function setNotificationPreference(key: NotificationKey, enabled: boolean) {
  state = {
    ...state,
    notifications: { ...state.notifications, [key]: enabled },
  }
  persist()
  emit()
}

export function setNotificationPreferences(input: Partial<Record<NotificationKey, boolean>>) {
  const updates: Partial<NotificationPreferences> = {}
  for (const key of NOTIFICATION_KEYS) {
    if (typeof input[key] === 'boolean') updates[key] = input[key] as boolean
  }
  state = {
    ...state,
    notifications: { ...state.notifications, ...updates },
  }
  persist()
  emit()
}

export function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, () => state, () => state)
}
