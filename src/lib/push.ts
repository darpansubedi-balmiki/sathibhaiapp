import { supabase } from './supabase'

const VAPID = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined

function b64ToBytes(b64: string): Uint8Array {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4)
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

export type PushStatus = 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on'

export function isIOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
}
export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true
}

export async function pushStatus(): Promise<PushStatus> {
  if (!('serviceWorker' in navigator)) return 'unsupported'
  if (!('PushManager' in window)) return isIOS() && !isStandalone() ? 'needs-install' : 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  return sub ? 'on' : 'off'
}

export async function enablePush(memberId: string): Promise<PushStatus> {
  if (!VAPID) throw new Error('Push key is not configured (VITE_VAPID_PUBLIC_KEY)')
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') return 'denied'
  const reg = await navigator.serviceWorker.ready
  const sub = (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID) as BufferSource }))
  const j = sub.toJSON()
  const { error } = await supabase.from('push_subscriptions').upsert(
    { member_id: memberId, endpoint: j.endpoint, p256dh: j.keys!.p256dh, auth: j.keys!.auth },
    { onConflict: 'endpoint' },
  )
  if (error) throw new Error(error.message)
  return 'on'
}
