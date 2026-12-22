import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useApp, useRoles } from './app'
import { supabase } from './supabase'
import { loanReadiness } from './loanReady'

export type Todo = {
  loans: number // loans waiting for my decision
  meetings: number // meetings waiting for chairman approval
  minutes: number // minutes waiting for chairman approval
  members: number // sign-ups waiting for approval
  receipts: number // payment receipts waiting for the treasurer
  rsvp: number // upcoming meetings I haven't replied to
  witness: number // loan requests waiting for my signature as witness
  unread: number // unread inbox messages
}
const EMPTY: Todo = { loans: 0, meetings: 0, minutes: 0, members: 0, receipts: 0, rsvp: 0, witness: 0, unread: 0 }
const head = { count: 'exact' as const, head: true }
const zero = Promise.resolve({ count: 0 })

/** Counts of things waiting for the signed-in member. Refreshes on every page change. */
export function useTodo(): Todo {
  const { me, settings } = useApp()
  const roles = useRoles()
  const loc = useLocation()
  const [todo, setTodo] = useState<Todo>(EMPTY)

  useEffect(() => {
    if (!me?.active) return
    let alive = true
    ;(async () => {
      const loanStates = roles.isChairman ? ['treasurer_ok'] : roles.isTreasurer ? ['requested', 'approved'] : []
      const now = new Date().toISOString()
      const [l, m, mi, mem, rc, up, mine, un, wit] = await Promise.all([
        loanStates.length ? supabase.from('loans').select('id, status, borrower_signed_at, cheque_photo_path, loan_witnesses(status)').in('status', loanStates) : Promise.resolve({ data: [] }),
        roles.isChairman ? supabase.from('meetings').select('id', head).eq('status', 'proposed') : zero,
        roles.isChairman ? supabase.from('meetings').select('id', head).eq('minutes_status', 'submitted') : zero,
        roles.isChairman ? supabase.from('profiles').select('id', head).eq('active', false) : zero,
        roles.canMoney ? supabase.from('payment_proofs').select('id', head).eq('status', 'pending') : zero,
        supabase.from('meetings').select('id').in('status', ['proposed', 'approved']).gt('starts_at', now),
        supabase.from('meeting_rsvp').select('meeting_id').eq('member_id', me.id),
        supabase.from('inbox').select('id', head).eq('read', false),
        supabase.from('loan_witnesses').select('loan_id, loans!inner(status)').eq('member_id', me.id).eq('status', 'pending').eq('loans.status', 'requested'),
      ])
      if (!alive) return
      const replied = new Set(((mine as any).data ?? []).map((r: { meeting_id: string }) => r.meeting_id))
      const upcoming = ((up as any).data ?? []) as { id: string }[]
      setTodo({
        loans: (((l as any).data ?? []) as any[]).filter((x) => x.status !== 'requested' || loanReadiness(x, x.loan_witnesses ?? [], settings?.min_witnesses ?? 2).ready).length, meetings: m.count ?? 0, minutes: mi.count ?? 0, members: mem.count ?? 0,
        receipts: rc.count ?? 0, rsvp: upcoming.filter((x) => !replied.has(x.id)).length,
        witness: ((wit as any).data ?? []).length, unread: un.count ?? 0,
      })
    })()
    return () => { alive = false }
  }, [me?.id, me?.active, me?.role, loc.pathname])

  return todo
}
