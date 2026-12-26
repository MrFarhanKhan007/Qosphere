import { useEffect, useRef, useState } from 'react'
import { validate, type Scenario } from './model.ts'
import type { Response } from './runner.ts'
import { Trace } from './trace.ts'

export const decisionMs = 2000

export function usePlayback() {
  const [trace, setTrace] = useState<Trace | null>(null)
  const [baseline, setBaseline] = useState<Trace | null>(null)
  const [playing, play] = useState(false)
  const [speed, setSpeed] = useState<number | 'guided'>('guided')
  const [selected, select] = useState(0)
  const [error, setError] = useState('')
  const [, draw] = useState(0)
  const worker = useRef<Worker | null>(null)
  function reset() {
    worker.current?.terminate()
    worker.current = null
    setTrace(null)
    setBaseline(null)
    play(false)
    select(0)
    setError('')
  }
  function run(s: Scenario, compare = false, stop?: number, step = false) {
    try {
      const config = validate(s)
      const cutoff = compare ? trace?.cutoff : stop
      const next = new Trace(structuredClone(s), cutoff)
      const w = new Worker(new URL('./runner.ts', import.meta.url), { type: 'module' })
      worker.current?.terminate()
      worker.current = w
      if (compare && trace) setBaseline(trace)
      else if (stop === undefined) setBaseline(null)
      setTrace(next)
      setError('')
      select(0)
      play(!step)
      w.onerror = (e) => {
        setError(e.message || 'Simulation worker failed')
        play(false)
      }
      w.onmessage = ({ data }: MessageEvent<Response>) => {
        if (w !== worker.current) return
        if (data.error) {
          setError(data.error)
          play(false)
          return
        }
        const first = !next.events.length
        next.append(data.events)
        next.done = data.done
        next.limited = data.limited
        if (stop !== undefined) next.seek(next.position(stop))
        if (first && (step || (speed === 'guided' && stop === undefined))) {
          const start = next.events.findIndex((e) => e.source)
          if (start >= 0) {
            next.seek(start + 1)
            select(next.events[start].id)
          }
        }
        if (!next.done && !next.limited) w.postMessage('more')
        else w.terminate()
        draw((n) => n + 1)
      }
      w.postMessage({ scenario: config, stop: cutoff })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  useEffect(() => () => worker.current?.terminate(), [])
  useEffect(() => {
    if (!trace || !playing) return
    const initial = trace.journey(selected || trace.state.lastId).at(-1)
    let last = performance.now(),
      elapsed = initial?.end ? (decisionMs * (trace.now - initial.t)) / (initial.end - initial.t) : 0,
      request = 0
    function tick(now: number) {
      if (!trace) return
      const delta = Math.min(now - last, 100)
      last = now
      if (speed === 'guided') {
        const id = selected || trace.state.lastId
        const current = trace.journey(id).at(-1)
        if (!selected && current) select(id)
        elapsed += delta
        if (!current || elapsed >= decisionMs) {
          const next = trace.nextGuided(id)
          if (next !== undefined && next >= trace.cursor) {
            trace.seek(next + 1)
            select(trace.events[next].id || id)
            elapsed = 0
            draw((n) => n + 1)
          }
        } else if (current.end && selected && trace.end >= current.end) {
          // Interpolate only real link travel. Never consume a co-timed router
          // decision until the current decision has had its full reading time.
          const at = current.t + Math.floor(((current.end - current.t) * elapsed) / decisionMs)
          if (at > trace.now) {
            trace.seek(trace.position(at), at)
            draw((n) => n + 1)
          }
        }
      } else {
        const t = Math.min(trace.end, trace.now + Math.round(delta * speed * 1e6))
        trace.seek(trace.position(t), t)
        draw((n) => n + 1)
      }
      if (trace.complete || (trace.limited && trace.cursor === trace.events.length)) play(false)
      else request = requestAnimationFrame(tick)
    }
    request = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(request)
  }, [trace, playing, speed, selected])
  function seek(n: number) {
    trace?.seek(n)
    play(false)
    draw((t) => t + 1)
  }
  function toggle(s: Scenario) {
    if (!trace) run(s)
    else if (trace.complete) {
      trace.seek(0)
      select(0)
      play(true)
    } else play(!playing)
  }
  function stop() {
    if (trace)
      run(trace.s, false, Math.max(1, trace.now + (trace.limited && trace.now === trace.end ? 0 : 1)))
  }
  const packetId = selected && trace?.journey(selected).length ? selected : (trace?.state.lastId ?? 0)
  const next = trace?.paths[packetId]?.indices.find((i) => i >= trace.cursor)
  function stepPacket() {
    if (next !== undefined) {
      select(packetId)
      seek(next + 1)
    }
  }
  return {
    packetId,
    canStepPacket: next !== undefined,
    stepPacket,
    trace,
    baseline,
    run,
    reset,
    playing,
    play,
    speed,
    setSpeed,
    selected,
    select,
    error,
    setError,
    seek,
    toggle,
    stop,
  }
}
export type Playback = ReturnType<typeof usePlayback>
