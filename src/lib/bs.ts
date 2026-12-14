// Bikram Sambat (Nepali calendar) helpers. Dates are passed around as
// 'YYYY-MM-DD' AD strings (what Postgres `date` columns give us) and shown in BS.
import NepaliDate from 'nepali-date-converter'
import { dateConfigMap } from 'nepali-date-converter'

export const BS_MONTHS_NP = ['बैशाख', 'जेठ', 'असार', 'साउन', 'भदौ', 'असोज', 'कार्तिक', 'मंसिर', 'पुष', 'माघ', 'फागुन', 'चैत']
export const BS_MONTHS_EN = ['Baisakh', 'Jestha', 'Asar', 'Shrawan', 'Bhadra', 'Ashwin', 'Kartik', 'Mangsir', 'Poush', 'Magh', 'Falgun', 'Chaitra']
const CONFIG_KEYS = ['Baisakh', 'Jestha', 'Asar', 'Shrawan', 'Bhadra', 'Aswin', 'Kartik', 'Mangsir', 'Poush', 'Magh', 'Falgun', 'Chaitra'] as const
const NP_DIGITS = '०१२३४५६७८९'

export type BS = { y: number; m: number; d: number } // m is 1..12

export function toNpDigits(s: string | number): string {
  return String(s).replace(/[0-9]/g, (c) => NP_DIGITS[Number(c)])
}

/** Today's date in Nepal, as 'YYYY-MM-DD', whatever the device/server time zone. */
export function todayNepal(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

function isoToLocal(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d)
}
function localToIso(dt: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`
}

export function adToBS(iso: string): BS {
  const b = new NepaliDate(isoToLocal(iso)).getBS()
  return { y: b.year, m: b.month + 1, d: b.date }
}

export function bsToAD(bs: BS): string {
  return localToIso(new NepaliDate(bs.y, bs.m - 1, bs.d).toJsDate())
}

export function bsMonthDays(y: number, m: number): number {
  const row = (dateConfigMap as any)[String(y)]
  if (!row) throw new Error(`BS year ${y} is outside the supported calendar`)
  return row[CONFIG_KEYS[m - 1]]
}

export function bsMonthName(m: number, lang: 'np' | 'en'): string {
  return (lang === 'np' ? BS_MONTHS_NP : BS_MONTHS_EN)[m - 1]
}

export function formatBS(iso: string | null | undefined, lang: 'np' | 'en' = 'np'): string {
  if (!iso) return '–'
  const { y, m, d } = adToBS(iso)
  const s = `${d} ${bsMonthName(m, lang)} ${y}`
  return lang === 'np' ? toNpDigits(s) : s
}

/** BS date as 2083/08/28 (the style used on Nepali forms). */
export function formatBSNumeric(iso: string | null | undefined, lang: 'np' | 'en' = 'np'): string {
  if (!iso) return '२०...... / ...... / ......'
  const { y, m, d } = adToBS(iso)
  const s = `${y}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`
  return lang === 'np' ? toNpDigits(s) : s
}

/** Date + time of an instant, in Nepal time, with the date in BS. */
export function formatDateTimeBS(ts: string, lang: 'np' | 'en' = 'np'): string {
  const dt = new Date(ts)
  const date = formatBS(todayNepal(dt), lang)
  const time = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kathmandu', hour: 'numeric', minute: '2-digit' }).format(dt)
  return `${date}, ${lang === 'np' ? toNpDigits(time.replace('AM', 'बिहान').replace('PM', 'बेलुका')) : time}`
}

export function addDays(iso: string, n: number): string {
  const d = isoToLocal(iso)
  d.setDate(d.getDate() + n)
  return localToIso(d)
}

export function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.UTC(+fromIso.slice(0, 4), +fromIso.slice(5, 7) - 1, +fromIso.slice(8, 10))
  const b = Date.UTC(+toIso.slice(0, 4), +toIso.slice(5, 7) - 1, +toIso.slice(8, 10))
  return Math.round((b - a) / 86400000)
}

/** The AD date on which the monthly payment for BS month (y, m) is due. */
export function monthlyDueDate(y: number, m: number, dueDay: number): string {
  return bsToAD({ y, m, d: Math.min(dueDay, bsMonthDays(y, m)) })
}

export function lateFee(y: number, m: number, paidOnIso: string, dueDay: number, perDay: number): number {
  return Math.max(0, daysBetween(monthlyDueDate(y, m, dueDay), paidOnIso)) * perDay
}

/** Previous n BS months ending with (y, m), newest first. */
export function recentBSMonths(from: BS, n: number): { y: number; m: number }[] {
  const out = []
  let { y, m } = from
  for (let i = 0; i < n; i++) {
    out.push({ y, m })
    m -= 1
    if (m === 0) { m = 12; y -= 1 }
  }
  return out
}
