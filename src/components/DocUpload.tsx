import { useEffect, useState } from 'react'
import { fileUrl, shrinkImage, supabase } from '../lib/supabase'
import { useT } from '../lib/app'

/** Upload/view one private document image (citizenship, NID). */
export function DocUpload({ memberId, label, path, onSaved, editable }: {
  memberId: string; label: string; path: string | null; onSaved: (path: string) => Promise<void>; editable: boolean
}) {
  const T = useT()
  const [url, setUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { fileUrl('private-docs', path).then(setUrl) }, [path])

  const upload = async (f: File) => {
    setBusy(true); setErr(null)
    try {
      const blob = await shrinkImage(f, 2000, 0.85)
      const p = `${memberId}/${label.replace(/\W+/g, '-').toLowerCase()}-${Date.now()}.jpg`
      const { error } = await supabase.storage.from('private-docs').upload(p, blob, { contentType: 'image/jpeg' })
      if (error) throw error
      await onSaved(p)
      if (path) await supabase.storage.from('private-docs').remove([path])
    } catch (e: any) { setErr(e.message) } finally { setBusy(false) }
  }

  return (
    <div className="card flat stack">
      <div className="row between"><strong className="small">{label}</strong>{path ? <span className="badge">✓</span> : <span className="badge grey">{T('Not uploaded', 'अपलोड छैन')}</span>}</div>
      {url && <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={label} style={{ width: '100%', maxHeight: 180, objectFit: 'contain', borderRadius: 8, background: '#f2f2f2' }} /></a>}
      {editable && (
        <label className="btn secondary sm">
          {busy ? T('Uploading…', 'अपलोड हुँदैछ…') : path ? T('Replace photo', 'फोटो बदल्नुहोस्') : T('Upload photo', 'फोटो अपलोड गर्नुहोस्')}
          <input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        </label>
      )}
      {err && <div className="error">{err}</div>}
    </div>
  )
}
