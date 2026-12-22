import { useEffect, useState } from 'react'
import { useApp, useT } from '../lib/app'
import { must, shrinkImage, supabase } from '../lib/supabase'
import type { MemberPrivate, Profile } from '../lib/types'
import { Avatar, Field, useAction } from './ui'
import { MapPicker } from './MapPicker'
import { DocUpload } from './DocUpload'
import { BSDateInput } from './BSDateInput'
import { House, Lock } from 'lucide-react'

const PUBLIC_FIELDS = ['full_name', 'full_name_np', 'phone', 'father_or_spouse_name', 'permanent_address', 'current_address',
  'emergency_contact_name', 'emergency_contact_phone', 'occupation', 'home_lat', 'home_lng', 'home_saved_at', 'photo_path'] as const

/** Edit a member's profile. Used by the member themselves, and by the chairman. */
export function ProfileForm({ member, onDone }: { member: Profile; onDone?: () => void }) {
  const T = useT()
  const { reload } = useApp()
  const [p, setP] = useState<Profile>(member)
  const [priv, setPriv] = useState<MemberPrivate | null>(null)
  const [saved, setSaved] = useState(false)
  const { busy, error, run } = useAction()

  useEffect(() => {
    supabase.from('member_private').select('*').eq('member_id', member.id).maybeSingle()
      .then(({ data }) => setPriv((data as MemberPrivate) ?? ({ member_id: member.id } as MemberPrivate)))
  }, [member.id])

  const set = (k: keyof Profile) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setSaved(false); setP({ ...p, [k]: e.target.value }) }
  const setPv = (k: keyof MemberPrivate) => (e: React.ChangeEvent<HTMLInputElement>) => { setSaved(false); setPriv({ ...priv!, [k]: e.target.value || null }) }

  const savePrivate = async (patch: Partial<MemberPrivate>) => {
    const next = { ...priv!, ...patch }
    setPriv(next)
    // The signature is saved separately (MySignature), so never send it back from here.
    const { signature: _s, signature_updated_at: _t, ...rest } = next
    must(await supabase.from('member_private').upsert({ ...rest, member_id: member.id, updated_at: new Date().toISOString() }))
  }

  const uploadPhoto = (f: File) => run(async () => {
    const blob = await shrinkImage(f, 500, 0.85)
    const path = `${member.id}/photo-${Date.now()}.jpg`
    must(await supabase.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' }))
    must(await supabase.from('profiles').update({ photo_path: path }).eq('id', member.id))
    if (p.photo_path) await supabase.storage.from('photos').remove([p.photo_path])
    setP({ ...p, photo_path: path })
    await reload()
  })

  const save = (e: React.FormEvent) => {
    e.preventDefault()
    run(async () => {
      const patch: any = {}
      for (const k of PUBLIC_FIELDS) patch[k] = (p as any)[k] === '' ? null : (p as any)[k]
      patch.full_name = p.full_name || ''
      must(await supabase.from('profiles').update(patch).eq('id', member.id))
      if (priv) await savePrivate({})
      await reload()
      setSaved(true)
      onDone?.()
    })
  }

  if (!priv) return null
  return (
    <form className="stack" onSubmit={save}>
      <div className="card stack center">
        <div style={{ display: 'grid', placeItems: 'center' }}><Avatar p={p} size="lg" /></div>
        <label className="btn secondary sm" style={{ justifySelf: 'center' }}>
          {T('Change photo', 'फोटो बदल्नुहोस्')}
          <input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && uploadPhoto(e.target.files[0])} />
        </label>
      </div>

      <div className="card form">
        <h2>{T('Basic details', 'आधारभूत विवरण')}</h2>
        <Field label={T('Full name (English)', 'पूरा नाम (अंग्रेजी)')}><input required value={p.full_name} onChange={set('full_name')} /></Field>
        <Field label={T('Full name (Nepali)', 'पूरा नाम (नेपाली)')}><input value={p.full_name_np ?? ''} onChange={set('full_name_np')} /></Field>
        <div className="two">
          <Field label={T('Mobile', 'मोबाइल')}><input type="tel" inputMode="tel" value={p.phone ?? ''} onChange={set('phone')} /></Field>
          <Field label={T('Email', 'इमेल')}><input value={p.email ?? ''} disabled /></Field>
        </div>
        <Field label={T("Father's / spouse's name", 'बुबा / पति वा पत्नीको नाम')}><input value={p.father_or_spouse_name ?? ''} onChange={set('father_or_spouse_name')} /></Field>
        <Field label={T('Occupation', 'पेशा')}><input value={p.occupation ?? ''} onChange={set('occupation')} /></Field>
        <Field label={T('Permanent address', 'स्थायी ठेगाना')}><input value={p.permanent_address ?? ''} onChange={set('permanent_address')} /></Field>
        <Field label={T('Current address', 'हालको ठेगाना')}><input value={p.current_address ?? ''} onChange={set('current_address')} /></Field>
        <div className="two">
          <Field label={T('Emergency contact', 'आपत्कालीन सम्पर्क व्यक्ति')}><input value={p.emergency_contact_name ?? ''} onChange={set('emergency_contact_name')} /></Field>
          <Field label={T('Their phone', 'उहाँको फोन')}><input type="tel" value={p.emergency_contact_phone ?? ''} onChange={set('emergency_contact_phone')} /></Field>
        </div>
      </div>

      <div className="card stack">
        <h2><House className="i" size={20} aria-hidden="true" /> {T('Home location', 'घरको लोकेसन')}</h2>
        <p className="muted small">{T('Stand at your home and press the button to pin it.', 'घरमै बसेर बटन थिच्नुहोस्, घरको पिन सेभ हुन्छ।')}</p>
        <MapPicker
          value={p.home_lat != null && p.home_lng != null ? { lat: p.home_lat, lng: p.home_lng } : null}
          onChange={(v) => { setSaved(false); setP({ ...p, home_lat: v.lat, home_lng: v.lng, home_saved_at: new Date().toISOString() }) }}
        />
      </div>

      <div className="card form">
        <div className="row between"><h2><Lock className="i" size={20} aria-hidden="true" /> {T('Private details', 'गोप्य विवरण')}</h2></div>
        <div className="alert green small">{T('Only you and the chairman can see this section.', 'यो भाग तपाईं र संयोजकले मात्र हेर्न सक्नुहुन्छ।')}</div>
        <Field label={T('Date of birth (BS)', 'जन्म मिति (वि.सं.)')}><BSDateInput value={priv.date_of_birth} onChange={(v) => { setSaved(false); setPriv({ ...priv, date_of_birth: v }) }} /></Field>
        <div className="two">
          <Field label={T('Citizenship no.', 'नागरिकता नं.')}><input value={priv.citizenship_no ?? ''} onChange={setPv('citizenship_no')} /></Field>
          <Field label={T('Issued district', 'जारी जिल्ला')}><input value={priv.citizenship_district ?? ''} onChange={setPv('citizenship_district')} /></Field>
        </div>
        <Field label={T('National ID (NID) no.', 'राष्ट्रिय परिचयपत्र नं.')}><input value={priv.nid_no ?? ''} onChange={setPv('nid_no')} /></Field>
        <div className="grid2">
          <DocUpload memberId={member.id} label={T('Citizenship front', 'नागरिकता अगाडि')} path={priv.citizenship_front_path} editable onSaved={(path) => savePrivate({ citizenship_front_path: path })} />
          <DocUpload memberId={member.id} label={T('Citizenship back', 'नागरिकता पछाडि')} path={priv.citizenship_back_path} editable onSaved={(path) => savePrivate({ citizenship_back_path: path })} />
        </div>
        <DocUpload memberId={member.id} label={T('National ID card', 'राष्ट्रिय परिचयपत्र')} path={priv.nid_path} editable onSaved={(path) => savePrivate({ nid_path: path })} />

        <h3>{T('Nominee (who receives your share if something happens)', 'हकवाला (केही भएमा तपाईंको हिस्सा पाउने व्यक्ति)')}</h3>
        <div className="two">
          <Field label={T('Name', 'नाम')}><input value={priv.nominee_name ?? ''} onChange={setPv('nominee_name')} /></Field>
          <Field label={T('Relation', 'नाता')}><input value={priv.nominee_relation ?? ''} onChange={setPv('nominee_relation')} /></Field>
        </div>
        <div className="two">
          <Field label={T('Phone', 'फोन')}><input type="tel" value={priv.nominee_phone ?? ''} onChange={setPv('nominee_phone')} /></Field>
          <Field label={T('Citizenship no.', 'नागरिकता नं.')}><input value={priv.nominee_citizenship_no ?? ''} onChange={setPv('nominee_citizenship_no')} /></Field>
        </div>

        <h3>{T('Bank account', 'बैंक खाता')}</h3>
        <div className="two">
          <Field label={T('Bank', 'बैंक')}><input value={priv.bank_name ?? ''} onChange={setPv('bank_name')} /></Field>
          <Field label={T('Branch', 'शाखा')}><input value={priv.bank_branch ?? ''} onChange={setPv('bank_branch')} /></Field>
        </div>
        <div className="two">
          <Field label={T('Account name', 'खातावालाको नाम')}><input value={priv.bank_account_name ?? ''} onChange={setPv('bank_account_name')} /></Field>
          <Field label={T('Account no.', 'खाता नं.')}><input value={priv.bank_account_no ?? ''} onChange={setPv('bank_account_no')} /></Field>
        </div>
      </div>

      {error && <div className="error">{error}</div>}
      {saved && <div className="alert green">✓ {T('Saved', 'सेभ भयो')}</div>}
      <button className="btn block" disabled={busy}>{busy ? T('Saving…', 'सेभ हुँदैछ…') : T('Save profile', 'प्रोफाइल सेभ गर्नुहोस्')}</button>
    </form>
  )
}
