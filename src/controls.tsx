import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import type { Scenario } from './model'

export function Brand() {
  return (
    <div className="brand">
      <img src="/qosphere.svg" width="33" height="33" alt="" />
      <span className="wordmark">
        Qo<span>sphere</span>
      </span>
    </div>
  )
}

export type Editor = { s: Scenario; edit: (apply: (draft: Scenario) => void) => void }
export function Modal({
  title,
  close,
  children,
  actions,
}: {
  title: string
  close: () => void
  children: ReactNode
  actions?: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog ref={ref} onCancel={close} aria-label={title}>
      <header>
        <h2>{title}</h2>
        <button className="icon" aria-label="Close" onClick={close}>
          <X />
        </button>
      </header>
      <section>{children}</section>
      <footer>
        {actions ?? (
          <button className="primary" onClick={close}>
            Done
          </button>
        )}
      </footer>
    </dialog>
  )
}
export function Toggle({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <button className="toggle" role="switch" aria-label={label} aria-checked={on} onClick={() => set(!on)}>
      <span />
    </button>
  )
}
export function Num({
  label,
  value,
  set,
  min = 0,
  max,
  step = 'any',
}: {
  label: string
  value: number
  set: (v: number) => void
  min?: number
  max?: number
  step?: string
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        value={Number.isFinite(value) ? Number(value.toPrecision(10)) : ''}
        min={min}
        max={max}
        step={step}
        onChange={(e) => set(e.target.valueAsNumber)}
      />
    </label>
  )
}
export function Text({ label, value, set }: { label: string; value: string; set: (v: string) => void }) {
  return (
    <label>
      {label}
      <input value={value} onChange={(e) => set(e.target.value)} />
    </label>
  )
}
export function Choice<T extends string>({
  label,
  value,
  options,
  set,
}: {
  label: string
  value: T
  options: readonly T[]
  set: (v: T) => void
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => set(e.target.value as T)}>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  )
}
export function Segments<T extends string>({
  value,
  options,
  set,
}: {
  value: T
  options: readonly T[]
  set: (v: T) => void
}) {
  return (
    <div className="segments">
      {options.map((o) => (
        <button key={o} data-option={o} aria-pressed={value === o} onClick={() => set(o)}>
          {o}
        </button>
      ))}
    </div>
  )
}
export function Mark({
  label,
  value,
  set,
  max = 63,
}: {
  label: string
  value: number
  set: (v: number) => void
  max?: number
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => set(Number(e.target.value))}>
        <option value={-1}>Keep</option>
        {Array.from({ length: max + 1 }, (_, i) => (
          <option key={i}>{i}</option>
        ))}
      </select>
    </label>
  )
}
