import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { Profile, Role, Settings } from './types'

export type Lang = 'np' | 'en'

type AppState = {
  session: Session | null
  me: Profile | null
  settings: Settings | null
  members: Profile[]
  lang: Lang
  setLang: (l: Lang) => void
  loading: boolean
  reload: () => Promise<void>
}

const Ctx = createContext<AppState>(null as any)

export function AppProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [me, setMe] = useState<Profile | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [members, setMembers] = useState<Profile[]>([])
  const [loading, setLoading] = useState(true)
  const [lang, setLangState] = useState<Lang>((localStorage.getItem('ui-lang') as Lang) || 'en')

  const setLang = (l: Lang) => {
    localStorage.setItem('ui-lang', l)
    document.documentElement.lang = l === 'np' ? 'ne' : 'en'
    setLangState(l)
  }

  const reload = useCallback(async () => {
    const { data } = await supabase.auth.getSession()
    const s = data.session
    setSession(s)
    if (!s) { setMe(null); setLoading(false); return }
    const [p, st, ms] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle(),
      supabase.from('settings').select('*').eq('id', 1).maybeSingle(),
      supabase.from('profiles').select('*').order('full_name'),
    ])
    setMe((p.data as Profile) ?? null)
    setSettings((st.data as Settings) ?? null)
    setMembers((ms.data as Profile[]) ?? [])
    setLoading(false)
  }, [])

  useEffect(() => {
    reload()
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') reload()
    })
    return () => data.subscription.unsubscribe()
  }, [reload])

  return (
    <Ctx.Provider value={{ session, me, settings, members, lang, setLang, loading, reload }}>{children}</Ctx.Provider>
  )
}

export const useApp = () => useContext(Ctx)

/** Translate inline: T('Members', 'सदस्यहरू') */
export function useT() {
  const { lang } = useApp()
  return (en: string, np: string) => (lang === 'np' ? np : en)
}

export function roleName(r: Role, lang: Lang): string {
  const names: Record<Role, [string, string]> = {
    member: ['Member', 'सदस्य'],
    treasurer: ['Treasurer', 'कोषाध्यक्ष'],
    secretary: ['Secretary', 'सचिव'],
    chairman: ['Chairman', 'संयोजक'],
  }
  return names[r][lang === 'np' ? 1 : 0]
}

export function useRoles() {
  const { me } = useApp()
  const r = me?.role
  return {
    isChairman: r === 'chairman',
    isTreasurer: r === 'treasurer',
    isSecretary: r === 'secretary',
    isOfficer: r === 'chairman' || r === 'treasurer' || r === 'secretary',
    canMoney: r === 'chairman' || r === 'treasurer',
    canMeetings: r === 'chairman' || r === 'secretary',
  }
}

export function memberName(members: Profile[], id: string | null | undefined, lang: Lang = 'en'): string {
  const m = members.find((x) => x.id === id)
  if (!m) return '–'
  return (lang === 'np' && m.full_name_np) || m.full_name || m.email || '–'
}
