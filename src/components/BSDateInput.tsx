import { useEffect, useState } from 'react'
import { useApp } from '../lib/app'
import { adToBS, bsMonthDays, bsMonthName, bsToAD, todayNepal } from '../lib/bs'

/** Pick a date in BS (year / month / day). Value in and out is an AD 'YYYY-MM-DD' string. */
export function BSDateInput({ value, onChange, minYear = 2000, maxYear }: {
  value: string | null; onChange: (iso: string | null) => void; minYear?: number; maxYear?: number
}) {
  const { lang } = useApp()
  const now = adToBS(todayNepal())
  const init = value ? adToBS(value) : null
  const [y, setY] = useState<number | ''>(init?.y ?? '')
  const [m, setM] = useState<number | ''>(init?.m ?? '')
  const [d, setD] = useState<number | ''>(init?.d ?? '')
  useEffect(() => {
    const b = value ? adToBS(value) : null
    setY(b?.y ?? ''); setM(b?.m ?? ''); setD(b?.d ?? '')
  }, [value])

  const top = maxYear ?? Math.min(2090, now.y + 1)
  const years = []; for (let i = top; i >= minYear; i--) years.push(i)
  const days = y && m ? bsMonthDays(y, m) : 32
  const emit = (yy: number | '', mm: number | '', dd: number | '') => {
    if (yy && mm && dd) onChange(bsToAD({ y: yy, m: mm, d: Math.min(dd, bsMonthDays(yy, mm)) }))
  }
  return (
    <div className="bsdate" style={{ display: 'grid', gridTemplateColumns: '1.1fr 1.4fr 0.9fr', gap: 6 }}>
      <select value={y} onChange={(e) => { const v = Number(e.target.value) || ''; setY(v); emit(v, m, d) }}>
        <option value="">{lang === 'np' ? 'साल' : 'Year'}</option>
        {years.map((v) => <option key={v} value={v}>{v}</option>)}
      </select>
      <select value={m} onChange={(e) => { const v = Number(e.target.value) || ''; setM(v); emit(y, v, d) }}>
        <option value="">{lang === 'np' ? 'महिना' : 'Month'}</option>
        {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{bsMonthName(i + 1, lang)}</option>)}
      </select>
      <select value={d} onChange={(e) => { const v = Number(e.target.value) || ''; setD(v); emit(y, m, v) }}>
        <option value="">{lang === 'np' ? 'गते' : 'Day'}</option>
        {Array.from({ length: days }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
      </select>
    </div>
  )
}
