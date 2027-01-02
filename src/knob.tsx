import { useEffect, useState } from 'react'
export function Slider({
  name,
  v,
  min = 0,
  max = 1,
  step = 0.01,
  on,
}: {
  name: string
  v: number
  min?: number
  max?: number
  step?: number
  on: (n: number) => void
}) {
  const [draft, set] = useState(v)
  useEffect(() => set(v), [v])
  return (
    <label className="studioSlider">
      <span>{name}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        aria-label={name}
        value={draft}
        onChange={(e) => set(+e.target.value)}
        onPointerUp={(e) => on(+e.currentTarget.value)}
        onKeyUp={(e) => on(+e.currentTarget.value)}
      />
      <output>{+draft.toFixed(2)}</output>
    </label>
  )
}
