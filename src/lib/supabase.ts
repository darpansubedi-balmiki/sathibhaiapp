import { createClient } from '@supabase/supabase-js'

/** Accept the project URL with or without a trailing slash or a /rest/v1 path. */
export function cleanSupabaseUrl(raw: string | undefined): string {
  return String(raw ?? '').trim().replace(/\/+$/, '').replace(/\/(rest|auth|storage)\/v1$/, '').replace(/\/+$/, '')
}
const url = cleanSupabaseUrl(import.meta.env.VITE_SUPABASE_URL as string)
const key = String(import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim()
export const configured = Boolean(url && key)
export const supabase = createClient(url || 'http://localhost', key || 'missing', {
  auth: { persistSession: true, autoRefreshToken: true },
})

/** Throw a readable error from a Supabase response. */
export function must<T>(res: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (res.error) throw new Error(res.error.message)
  return res.data as NonNullable<T>
}

/** Signed URL for a file in a private bucket (valid 1 hour). */
const urlCache = new Map<string, { url: string; at: number }>()
export async function fileUrl(bucket: string, path: string | null | undefined): Promise<string | null> {
  if (!path) return null
  const k = bucket + '/' + path
  const hit = urlCache.get(k)
  if (hit && Date.now() - hit.at < 50 * 60 * 1000) return hit.url
  const { data } = await supabase.storage.from(bucket).createSignedUrl(path, 3600)
  if (data?.signedUrl) urlCache.set(k, { url: data.signedUrl, at: Date.now() })
  return data?.signedUrl ?? null
}

/** Shrink a photo on the phone before upload so it stays small. */
export async function shrinkImage(file: File, maxSide = 1600, quality = 0.82): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale)
  canvas.height = Math.round(bmp.height * scale)
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  return await new Promise((res) => canvas.toBlob((b) => res(b ?? file), 'image/jpeg', quality))
}

/** Tell the server to send a notification about something that just happened. */
export async function notify(event: string, id: string) {
  try {
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token
    if (!token) return
    await fetch('/api/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ event, id }),
    })
  } catch {
    // Notifications are best effort; the action itself already succeeded.
  }
}
