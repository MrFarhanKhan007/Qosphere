import ipaddr from 'ipaddr.js'
import {
  colors,
  ds,
  packetOffset,
  queue,
  second,
  validate,
  v6,
  windows,
  wireBytes,
  type Packet,
  type Scenario,
} from './model.ts'
import { Bucket, classify, makeAQM, makeMeter, remark, scheduler } from './qos.ts'
import { outMac, sinkMac } from './packets.ts'

export { second }
export const stages = [
  'Generate',
  'Ingress',
  'Classify',
  'Police',
  'Mark',
  'Route',
  'Queue',
  'Shape',
  'Schedule',
  'Transmit',
  'Receive',
  'Drop',
  'Flow',
  'End',
] as const
export type Stage = (typeof stages)[number]
export type Source = { flow: number; member: number; pass: number; n: number; packet: Packet }
export type Decision = {
  t: number
  id: number
  stage: Stage
  label: string
  reason: string
  source?: Source
  flow?: number
  pass?: number
  q?: number
  cls?: number
  end?: number
  avg?: number
  header?: Packet
  until?: number
}
type Job = { t: number; phase: number; seq: number; run: () => void }
const before = (a: Job, b: Job) => a.t - b.t || a.phase - b.phase || a.seq - b.seq
class Calendar {
  heap: Job[] = []
  sequence = 0
  add(t: number, phase: number, run: () => void) {
    const h = this.heap,
      item = { t, phase, seq: this.sequence++, run }
    let i = h.length
    while (i && before(item, h[(i - 1) >> 1]) < 0) {
      h[i] = h[(i - 1) >> 1]
      i = (i - 1) >> 1
    }
    h[i] = item
  }
  pop() {
    const h = this.heap,
      first = h[0],
      last = h.pop()!
    if (h.length) {
      let i = 0
      while (2 * i + 1 < h.length) {
        let j = 2 * i + 1
        if (j + 1 < h.length && before(h[j + 1], h[j]) < 0) j++
        if (before(last, h[j]) <= 0) break
        h[i] = h[j]
        i = j
      }
      h[i] = last
    }
    return first
  }
}
type Waiting = { id: number; p: Packet; cls: number; arrival: number; wait: number }
const duration = (bytes: number, mbps: number) => Math.ceil((bytes * 8000) / mbps)

export function* simulate(input: Scenario, stopAt = Infinity, packetLimit = Infinity): Generator<Decision> {
  const s = validate(input),
    clock = new Calendar()
  const configs = s.qos ? s.queues : [queue(0)]
  const queues = configs.map((q) => ({
    items: [] as Waiting[],
    bytes: 0,
    aqm: makeAQM(q, s.output),
    shape: q.shaper.enabled ? new Bucket(q.shaper.rate, q.shaper.burst) : null,
  }))
  const shape = s.qos && s.shaper.enabled ? new Bucket(s.shaper.rate, s.shaper.burst) : null
  const meter = makeMeter(s.policer)
  const pick = scheduler(s.qos ? s.scheduler : 'RR', configs)
  let seed = s.seed
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const propagation = Math.round(s.delay * 1e6)
  let time = 0,
    nextId = 0,
    inputFree = 0,
    outputFree = 0,
    wake = Infinity
  const events: Decision[] = []
  function emit(id: number, stage: Stage, label: string, reason: string, extra: Partial<Decision> = {}) {
    events.push({ t: time, id, stage, label, reason, ...extra })
  }
  function request(t: number) {
    const due = Math.max(t, outputFree)
    if (due >= wake) return
    wake = due
    clock.add(due, 3, () => {
      if (wake !== due) return
      wake = Infinity
      transmit()
    })
  }
  function transmit() {
    const sizes = queues.map((q) => q.items[0]?.p.size || 0)
    const times = queues.map((q, i) => {
      if (!sizes[i]) return Infinity
      const at = Math.max(q.shape?.ready(time, sizes[i]) ?? time, shape?.ready(time, sizes[i]) ?? time)
      const head = q.items[0]
      if (at > time && head.wait !== at) {
        head.wait = at
        emit(
          head.id,
          'Shape',
          'Waiting',
          `Q${i} lacks credit for ${sizes[i]} B; eligible at ${(at / 1e6).toFixed(4)} ms`,
          { q: i, until: at },
        )
      }
      return at
    })
    const eligible = times.map((t) => t <= time)
    if (!eligible.some(Boolean)) {
      request(Math.min(...times))
      return
    }
    const { i, why } = pick(
      sizes,
      eligible,
      queues.map((q) => q.items.length === 1),
    )
    const q = queues[i],
      { id, p, cls, arrival } = q.items.shift()!
    q.bytes -= p.size
    if (!q.items.length) q.aqm.empty(time)
    if (q.shape || shape) {
      const charges = [q.shape, shape]
        .map((b, j) =>
          b ? `${j ? 'port' : 'queue'} ${b.credit.toFixed(2)} → ${(b.credit - p.size).toFixed(2)} B` : '',
        )
        .filter(Boolean)
      emit(id, 'Shape', 'Eligible', `Enough credit · ${charges.join(' · ')}`, { q: i })
    }
    q.shape?.charge(p.size)
    shape?.charge(p.size)
    const choices = times
      .map((_, j) => `Q${j} ${eligible[j] ? 'ready' : sizes[j] ? 'shaped' : 'empty'}`)
      .join(', ')
    const algo = s.qos ? s.scheduler : 'FIFO'
    emit(
      id,
      'Schedule',
      `${algo} · Q${i}`,
      `${choices} · ${why} · waited ${((time - arrival) / 1e6).toFixed(4)} ms`,
      { q: i },
    )
    const r = s.classes[cls]
    const diff = s.qos ? remark(p, r.exitMark, r.exitPcp) : 'QoS bypass'
    const bytes = wireBytes(p),
      end = time + duration(bytes - 12, s.output) + propagation
    outputFree = time + duration(bytes, s.output)
    emit(id, 'Transmit', ds(p.dscp), `${diff} · ${bytes} wire bytes including gap · ${s.output} Mbps`, {
      end,
      header: { ...p },
      q: i,
    })
    clock.add(end, 0, () =>
      emit(id, 'Receive', 'Delivered', `DUT3 received ${p.size} IP bytes · ${ds(p.dscp)} · ECN ${p.ecn}`),
    )
    if (queues.some((x) => x.items.length)) request(outputFree)
  }
  function arrive(id: number, original: Packet) {
    const p = { ...original }
    const match = s.qos
      ? classify(s, p)
      : { i: s.classes.length - 1, priority: 0, reason: 'QoS off · all packets share one finite FIFO' }
    const r = s.classes[match.i]
    emit(id, 'Classify', s.qos ? r.name : 'Bypassed', match.reason, { cls: match.i })
    let color = 0
    if (s.qos && s.policer.enabled && r.police) {
      const result = meter(time, p.size)
      color = result.color
      const action = s.policer.actions[color]
      const diff = action.mode === 'Remark' ? remark(p, action.value, -1) : action.mode
      emit(id, 'Police', colors[color], `${result.reason} · ${diff}`, { header: { ...p } })
      if (action.mode === 'Drop') {
        emit(id, 'Drop', 'Policer', `${colors[color]} action: discard at ingress`)
        return
      }
    }
    if (s.qos) {
      let change = remark(p, r.precedence >= 0 ? (r.precedence << 3) | (p.dscp & 7) : r.mark, r.pcp)
      if (r.translate !== 'None') {
        const mapped =
          r.translate === 'DSCP to PCP'
            ? remark(p, -1, s.dscpToPcp[p.dscp])
            : p.vlan
              ? remark(p, s.pcpToDscp[p.pcp], -1)
              : 'Skipped: no tag'
        change += ` · ${r.translate}: ${mapped}`
      }
      emit(id, 'Mark', ds(p.dscp), change, { header: { ...p } })
    }
    if (p.ttl <= 1) {
      emit(id, 'Drop', 'TTL expired', 'Hop limit reached zero at DUT2')
      return
    }
    if (v6(p) ? ipaddr.parse(p.dst).range() === 'multicast' : Number(p.dst.split('.')[0]) >= 224) {
      emit(id, 'Drop', 'No route', 'This profile has only a unicast default route')
      return
    }
    p.ttl--
    p.srcMac = outMac
    p.dstMac = sinkMac
    emit(
      id,
      'Route',
      'out0',
      `${v6(p) ? '::/0' : '0.0.0.0/0'} via DUT3 · TTL ${original.ttl} → ${p.ttl} · Ethernet rewritten`,
      { header: { ...p } },
    )
    const key =
      s.mapping === 'DSCP' ? p.dscp : s.mapping === 'Priority' ? match.priority : p.vlan ? p.pcp : -1
    const i = !s.qos ? 0 : r.queue >= 0 ? r.queue : key < 0 ? 0 : s.map[s.mapping][key]
    const how = !s.qos
      ? 'Baseline FIFO'
      : r.queue >= 0
        ? `${r.name} override`
        : key < 0
          ? 'No tag: fallback Q0'
          : `${s.mapping} ${key}`
    const q = queues[i],
      config = configs[i]
    const result = q.aqm.admit(time, config.unit === 'bytes' ? q.bytes : q.items.length, p, color, random)
    const info = `${how} → Q${i} · ${result.reason}`
    const data = { q: i, avg: result.avg, header: { ...p } }
    if (result.drop) {
      emit(id, 'Drop', result.drop, info, data)
      return
    }
    q.bytes += p.size
    q.items.push({ id, p, cls: match.i, arrival: time, wait: 0 })
    emit(id, 'Queue', `Q${i} · ${q.items.length} waiting`, info, data)
    request(time)
  }
  const plan = windows(s),
    period = Math.round(Math.max(...plan.map((w) => w.end)) * second)
  function pass(k: number) {
    const base = k * period
    for (const w of plan) {
      const start = base + Math.round(w.start * second),
        end = Math.min(stopAt, base + Math.round(w.end * second))
      if (start >= end) continue
      clock.add(start, 1, () =>
        emit(0, 'Flow', s.flows[w.i].name, `Pass ${k + 1} · ${s.mode}`, { flow: w.i, pass: k, until: end }),
      )
      w.packets.forEach((packet, member) => {
        function generate(n: number) {
          const due = start + packetOffset(n, packet.pps)
          if (due >= end) return
          clock.add(due, 2, () => {
            // Stop can occur between generators scheduled for the same nanosecond.
            if (nextId >= packetLimit) return
            const id = ++nextId
            emit(
              id,
              'Generate',
              packet.name,
              `${s.flows[w.i].name} · ${packet.size} IP bytes · ${ds(packet.dscp)}`,
              { source: { packet, n, flow: w.i, member, pass: k } },
            )
            const tx = Math.max(inputFree, time),
              bytes = wireBytes(packet)
            const rx = tx + duration(bytes - 12, s.input) + propagation
            inputFree = tx + duration(bytes, s.input)
            clock.add(tx, 2, () =>
              emit(id, 'Ingress', 'DUT1 → DUT2', `${s.input} Mbps · ${bytes} wire bytes`, { end: rx }),
            )
            clock.add(rx, 1, () => arrive(id, packet))
            generate(n + 1)
          })
        }
        generate(0)
      })
    }
    const next = base + period
    if ((!s.passes || k + 1 < s.passes) && next < stopAt) clock.add(next, 1, () => pass(k + 1))
    else
      clock.add(Math.min(next, stopAt), 1, () =>
        emit(0, 'End', 'Generation ended', 'Draining queues and in-flight packets'),
      )
  }
  pass(0)
  while (clock.heap.length) {
    const job = clock.pop()
    time = job.t
    job.run()
    yield* events
    events.length = 0
  }
}
