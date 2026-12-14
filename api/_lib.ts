// Shared server code for the Vercel functions (runs on the server only).
import { createClient } from '@supabase/supabase-js'
import * as webpush from 'web-push'

const url = String(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim()
  .replace(/\/+$/, '').replace(/\/(rest|auth|storage)\/v1$/, '').replace(/\/+$/, '')
const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()

export const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

let vapidReady = false
function initVapid() {
  if (vapidReady) return true
  const pub = process.env.VITE_VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY
  if (!pub || !priv) return false
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@example.com', pub, priv)
  vapidReady = true
  return true
}

export type Msg = { title: string; body: string; url?: string; tag?: string }

/** Record a key; returns false if it was already recorded (so we never send twice). */
export async function once(key: string): Promise<boolean> {
  const { error } = await admin.from('notification_log').insert({ key })
  if (!error) return true
  if (error.code === '23505') return false
  throw new Error(error.message)
}

export async function activeMembers(): Promise<{ id: string; role: string }[]> {
  const { data } = await admin.from('profiles').select('id, role').eq('active', true)
  return data ?? []
}

export async function idsByRole(...roles: string[]): Promise<string[]> {
  return (await activeMembers()).filter((m) => roles.includes(m.role)).map((m) => m.id)
}

/** Put the message in each member's in-app inbox and push it to their phones. */
export async function sendTo(memberIds: string[], msg: Msg): Promise<number> {
  const ids = [...new Set(memberIds.filter(Boolean))]
  if (!ids.length) return 0
  await admin.from('inbox').insert(ids.map((id) => ({ member_id: id, title: msg.title, body: msg.body, url: msg.url ?? null })))
  if (!initVapid()) return 0
  const { data: subs } = await admin.from('push_subscriptions').select('*').in('member_id', ids)
  let sent = 0
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 60 * 60 * 24 })
      sent++
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) await admin.from('push_subscriptions').delete().eq('id', s.id)
    }
  }))
  return sent
}

export function npDigits(s: string | number) {
  return String(s).replace(/[0-9]/g, (c) => '०१२३४५६७८९'[Number(c)])
}
export function npRs(n: number | string) {
  return 'रु. ' + npDigits(new Intl.NumberFormat('en-IN').format(Math.round(Number(n))))
}
export function npName(p: { full_name?: string | null; full_name_np?: string | null } | null | undefined) {
  return p?.full_name_np || p?.full_name || 'सदस्य'
}
