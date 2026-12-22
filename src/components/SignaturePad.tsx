import { useEffect, useRef, useState } from 'react'
import { Eraser } from 'lucide-react'
import { useT } from '../lib/app'

/** Finger or mouse signature. Calls onChange with a PNG data URL, or null when cleared. */
export function SignaturePad({ onChange }: { onChange: (png: string | null) => void }) {
  const T = useT()
  const ref = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const last = useRef<{ x: number; y: number } | null>(null)
  const [empty, setEmpty] = useState(true)

  useEffect(() => {
    const c = ref.current!
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    c.width = c.offsetWidth * ratio
    c.height = c.offsetHeight * ratio
    const ctx = c.getContext('2d')!
    ctx.scale(ratio, ratio)
    ctx.lineWidth = 2.4
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#10213a'
  }, [])

  const pos = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const down = (e: React.PointerEvent) => {
    ref.current!.setPointerCapture(e.pointerId)
    drawing.current = true
    last.current = pos(e)
    const ctx = ref.current!.getContext('2d')!
    ctx.beginPath(); ctx.arc(last.current.x, last.current.y, 1.1, 0, Math.PI * 2); ctx.fillStyle = '#10213a'; ctx.fill()
  }
  const move = (e: React.PointerEvent) => {
    if (!drawing.current || !last.current) return
    const p = pos(e)
    const ctx = ref.current!.getContext('2d')!
    ctx.beginPath(); ctx.moveTo(last.current.x, last.current.y); ctx.lineTo(p.x, p.y); ctx.stroke()
    last.current = p
  }
  const up = () => {
    if (!drawing.current) return
    drawing.current = false
    setEmpty(false)
    onChange(ref.current!.toDataURL('image/png'))
  }
  const clear = () => {
    const c = ref.current!
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height)
    setEmpty(true)
    onChange(null)
  }

  return (
    <div className="sigpad">
      <canvas ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        aria-label={T('Signature box. Sign with your finger.', 'हस्ताक्षर गर्ने ठाउँ। औंलाले हस्ताक्षर गर्नुहोस्।')} />
      {empty && <span className="hint">{T('Sign here with your finger', 'यहाँ औंलाले हस्ताक्षर गर्नुहोस्')}</span>}
      <button type="button" className="btn ghost sm clear" onClick={clear}><Eraser className="i" size={16} aria-hidden="true" /> {T('Clear', 'मेटाउनुहोस्')}</button>
    </div>
  )
}

export function SignatureImg({ src, label }: { src: string | null | undefined; label: string }) {
  if (!src || !src.startsWith('data:image/png;base64,')) return null
  return <img className="sigimg" src={src} alt={label} />
}
