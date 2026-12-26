import type { Decision, Source } from './engine.ts'
import { second, type Scenario } from './model.ts'

function counters() {
  return {
    sent: 0,
    rx: 0,
    drops: 0,
    bytes: 0,
    latency: 0,
    jitter: 0,
    pairs: 0,
    ce: 0,
    delays: [] as number[],
  }
}
export type Counters = ReturnType<typeof counters>
function frame(s: Scenario) {
  return {
    total: counters(),
    flows: s.flows.map(counters),
    classes: s.classes.map(counters),
    streams: s.flows.map((f) => f.members.map(() => ({ ...counters(), last: -1 }))),
    queues: (s.qos ? s.queues : [s.queues[0]]).map(() => ({
      ids: new Set<number>(),
      bytes: 0,
      drops: 0,
      peak: 0,
      avg: 0,
      last: 0,
      area: 0,
      stats: counters(),
    })),
    active: new Map<number, number>(),
    reasons: new Map<string, number>(),
    flowsOn: new Map<number, Decision>(),
    lastId: 0,
    drain: 0,
  }
}
export type Path = { source: Source; indices: number[]; birth: number; cls?: number; q?: number }
export type Cutoff = { at: number; count: number }
export function sameInputs(a: Scenario, b: Scenario) {
  const inputs = (s: Scenario) =>
    JSON.stringify([s.mode, s.passes, s.custom, s.flows, s.input, s.output, s.delay])
  return inputs(a) === inputs(b)
}
export class Trace {
  s: Scenario
  events: Decision[] = []
  paths: Path[] = []
  state: ReturnType<typeof frame>
  cursor = 0
  now = 0
  done = false
  limited = false
  cutoff?: Cutoff
  checkpoints = new Map<number, ReturnType<typeof frame>>()
  constructor(s: Scenario, cutoff?: Cutoff) {
    this.s = s
    this.state = frame(s)
    this.cutoff = cutoff
  }
  append(events: Decision[]) {
    for (const e of events) {
      if (e.id) {
        if (e.source) this.paths[e.id] = { source: e.source, birth: e.t, indices: [] }
        const path = this.paths[e.id]
        path.indices.push(this.events.length)
        if (e.cls !== undefined) path.cls = e.cls
        if (e.q !== undefined) path.q = e.q
      }
      this.events.push(e)
    }
  }
  get end() {
    return this.events.at(-1)?.t ?? 0
  }
  get complete() {
    return this.done && this.cursor === this.events.length
  }
  get stopPosition(): Cutoff {
    return { at: Math.min(this.now + 1, this.cutoff?.at ?? Infinity), count: this.state.total.sent }
  }
  nextGuided(id: number) {
    const last = this.journey(id).at(-1)
    const finished = this.done || this.limited
    if (last && last.stage !== 'Receive' && last.stage !== 'Drop') {
      const next = this.paths[id].indices.find((i) => i >= this.cursor)
      // A packet's next decision may be in a later worker batch.
      if (next !== undefined || !finished) return next
    }
    // Start a fresh journey without rewinding packets that moved concurrently.
    const start = this.paths[this.state.total.sent + 1]?.indices[0]
    if (start !== undefined || !finished) return start
    // Once generation stops, follow remaining packets through the drain.
    let i = this.cursor
    while (i < this.events.length && !this.events[i].id) i++
    return Math.min(i, this.events.length - 1)
  }
  position(t: number) {
    let lo = 0,
      hi = this.events.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (this.events[mid].t <= t) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  seek(pos: number, t?: number) {
    pos = Math.max(0, Math.min(this.events.length, pos))
    if (pos < this.cursor) {
      this.cursor = Math.floor(pos / 10000) * 10000
      this.state = this.cursor ? structuredClone(this.checkpoints.get(this.cursor)!) : frame(this.s)
    }
    while (this.cursor < pos) {
      this.reduce(this.events[this.cursor++])
      if (this.cursor % 10000 === 0 && !this.checkpoints.has(this.cursor))
        this.checkpoints.set(this.cursor, structuredClone(this.state))
    }
    this.now = t ?? (pos ? this.events[pos - 1].t : 0)
  }
  reduce(e: Decision) {
    const st = this.state
    if (e.stage === 'Flow') st.flowsOn.set(e.flow!, e)
    if (e.stage === 'End') st.drain = e.t
    if (!e.id) return
    st.lastId = e.id
    const path = this.paths[e.id],
      src = path.source,
      p = src.packet
    const stream = st.streams[src.flow][src.member]
    const groups = [st.total, st.flows[src.flow], stream]
    if (e.source) groups.forEach((g) => g.sent++)
    if (e.end) st.active.set(e.id, this.cursor - 1)
    if (e.stage === 'Classify' || e.stage === 'Receive') st.active.delete(e.id)
    if (e.cls !== undefined) st.classes[e.cls].sent++
    if (e.q !== undefined) {
      const q = st.queues[e.q]
      if (e.avg !== undefined) q.avg = e.avg
      q.area += q.ids.size * (e.t - q.last)
      q.last = e.t
      if (e.stage === 'Queue' || e.stage === 'Drop') q.stats.sent++
      if (e.stage === 'Queue') {
        q.ids.add(e.id)
        q.bytes += p.size
        q.peak = Math.max(q.peak, q.ids.size)
      }
      if (e.stage === 'Schedule') {
        q.ids.delete(e.id)
        q.bytes -= p.size
      }
      if (e.stage === 'Drop') q.drops++
    }
    if (e.stage !== 'Drop' && e.stage !== 'Receive') return
    if (path.cls !== undefined) groups.push(st.classes[path.cls])
    if (path.q !== undefined) groups.push(st.queues[path.q].stats)
    if (e.stage === 'Drop') {
      groups.forEach((g) => g.drops++)
      st.reasons.set(e.label, (st.reasons.get(e.label) || 0) + 1)
    } else {
      const latency = (e.t - path.birth) / 1e6
      const tx = path.indices.find((i) => this.events[i].stage === 'Transmit')
      const ce = tx !== undefined && this.events[tx].header?.ecn === 3
      for (const g of groups) {
        g.rx++
        g.bytes += p.size
        g.latency += latency
        g.delays.push(latency)
        if (ce && p.ecn !== 3) g.ce++
        if (stream.last >= 0) {
          g.jitter += Math.abs(latency - stream.last)
          g.pairs++
        }
      }
      stream.last = latency
    }
  }
  get seconds() {
    return this.now / second
  }
  journey(id: number) {
    return this.paths[id]?.indices.filter((i) => i < this.cursor).map((i) => this.events[i]) ?? []
  }
}
