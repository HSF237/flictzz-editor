import { useEffect, useRef, useState } from 'react'
// Small arithmetic parser, with no code evaluation.
export function calculate(text: string) {
  const s = text.replace(/\s/g, '')
  let i = 0
  function factor(): number {
    if (s[i] === '-') {
      i++
      return -factor()
    }
    if (s[i] === '(') {
      i++
      const v = sum()
      if (s[i++] !== ')') throw Error()
      return v
    }
    const n = s.slice(i).match(/^(?:\d+\.?\d*|\.\d+)/)?.[0]
    if (!n) throw Error()
    i += n.length
    return Number(n)
  }
  function term() {
    let v = factor()
    while (['*', '/'].includes(s[i])) v = s[i++] === '*' ? v * factor() : v / factor()
    return v
  }
  function sum() {
    let v = term()
    while (['+', '-'].includes(s[i])) v = s[i++] === '+' ? v + term() : v - term()
    return v
  }
  const v = sum()
  if (i !== s.length || !Number.isFinite(v)) throw Error()
  return v
}
export function Field({
  name,
  value,
  reset,
  change,
  unit = '',
}: {
  name: string
  value: number
  reset: number
  change: (n: number) => void
  unit?: string
}) {
  const show = String(+value.toFixed(3)),
    [input, set] = useState(show)
  const start = useRef<number | null>(null)
  useEffect(() => set(show), [show])
  function commit() {
    try {
      const n = calculate(input)
      if (n !== value) change(n)
    } catch {}
    set(show)
  }
  return (
    <label className="field">
      <span>{name}</span>
      <div>
        <input
          aria-label={name}
          value={input}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') set(show)
          }}
          onBlur={commit}
          onDoubleClick={() => {
            set(String(reset))
            change(reset)
          }}
          onPointerDown={(e) => {
            start.current = e.clientX
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => {
            if (start.current !== null && Math.abs(e.clientX - start.current) > 2)
              set(String(value + Math.round(e.clientX - start.current)))
          }}
          onPointerUp={(e) => {
            if (start.current !== null && Math.abs(e.clientX - start.current) > 2) e.currentTarget.blur()
            start.current = null
          }}
        />
        <small>{unit}</small>
      </div>
    </label>
  )
}
