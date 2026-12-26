import ipaddr from 'ipaddr.js'
import { ds, inList, protocol, v6, type Condition, type Packet, type Scenario, type Queue } from './model.ts'

function check(p: Packet, priority: number, c: Condition) {
  const values: Record<Condition['field'], number | string | undefined> = {
    'Src IP': p.src,
    'Dst IP': p.dst,
    'Src MAC': p.srcMac,
    'Dst MAC': p.dstMac,
    'Src port': p.kind === 'ICMP' ? undefined : p.sport,
    'Dst port': p.kind === 'ICMP' ? undefined : p.dport,
    DSCP: p.dscp,
    Precedence: p.dscp >> 3,
    PCP: p.vlan ? p.pcp : undefined,
    VLAN: p.vlan || undefined,
    Priority: priority,
    Protocol: protocol(p),
    'TCP flags': protocol(p) === 'TCP' ? p.flags : undefined,
    'ICMP type': p.kind === 'ICMP' ? (v6(p) ? 128 : 8) : undefined,
    'ICMP code': p.kind === 'ICMP' ? 0 : undefined,
    EtherType: v6(p) ? 34525 : 2048,
    Ingress: 'in0',
    'Logical interface': p.vlan ? `in0.${p.vlan}` : 'in0',
    Fragmented: 'no',
  }
  const v = values[c.field]
  let match = false
  if (typeof v === 'number') match = inList(v, c.value)
  else if (v !== undefined && c.field.endsWith('IP')) {
    const a = ipaddr.parse(v)
    const [net, len] = ipaddr.parseCIDR(
      c.value.includes('/') ? c.value : `${c.value}/${c.value.includes(':') ? 128 : 32}`,
    )
    match = a.kind() === net.kind() && a.match(net, len)
  } else match = v?.toLowerCase() === c.value.toLowerCase()
  return { match, text: `${c.field} ${v ?? 'absent'} ${match ? 'matches' : 'misses'} ${c.value}` }
}
export function classify(s: Scenario, p: Packet) {
  let priority = s.trust === 'DSCP' ? s.trustMap[p.dscp] : s.trust === 'PCP' && p.vlan ? s.pcpMap[p.pcp] : 0
  const reasons = [`${s.trust} → internal priority ${priority}`]
  for (const [i, r] of s.classes.entries()) {
    if (!r.enabled) {
      reasons.push(`${r.name}: disabled`)
      continue
    }
    const checks = r.conditions.map((c) => check(p, priority, c))
    const hit =
      !checks.length || (r.logic === 'All' ? checks.every((c) => c.match) : checks.some((c) => c.match))
    reasons.push(
      `${r.name}: ${checks.map((c) => c.text).join(` ${r.logic === 'All' ? 'and' : 'or'} `) || 'fallback'}`,
    )
    if (hit) {
      if (r.priority >= 0) {
        priority = r.priority
        reasons.push(`Override priority → ${priority}`)
      }
      return { i, priority, reason: reasons.join(' · ') }
    }
  }
  throw Error('Missing default class')
}

export function remark(p: Packet, dscp: number, pcp: number) {
  const changes = []
  if (dscp >= 0) {
    changes.push(`DSCP ${ds(p.dscp)} → ${ds(dscp)}; ECN ${p.ecn} preserved`)
    p.dscp = dscp
  }
  if (pcp >= 0) {
    changes.push(p.vlan ? `PCP ${p.pcp} → ${pcp}` : 'PCP skipped: no tag')
    if (p.vlan) p.pcp = pcp
  }
  return changes.join(' · ') || 'Headers preserved'
}

// Scale the decimal Mbps rate to integer units per ns, retaining fractional bytes
// across arrivals. Convert to floating point only for display.
export class Bucket {
  private readonly rate: bigint
  private readonly unit: bigint
  private readonly limit: bigint
  private available: bigint
  private last = 0
  constructor(rate: number, burst: number) {
    const [whole, fraction = ''] = String(rate).split('.')
    this.rate = BigInt(whole + fraction)
    this.unit = 8000n * 10n ** BigInt(fraction.length)
    this.limit = this.available = BigInt(burst) * this.unit
  }
  get credit() {
    return Number(this.available) / Number(this.unit)
  }
  covers(size: number) {
    return this.available >= BigInt(size) * this.unit
  }
  charge(size: number) {
    this.available -= BigInt(size) * this.unit
  }
  refill(t: number, excess?: Bucket) {
    this.available += BigInt(t - this.last) * this.rate
    this.last = t
    if (this.available <= this.limit) return
    if (excess) {
      excess.available += this.available - this.limit
      if (excess.available > excess.limit) excess.available = excess.limit
    }
    this.available = this.limit
  }
  ready(t: number, size: number) {
    this.refill(t)
    const short = BigInt(size) * this.unit - this.available
    return short <= 0n ? t : t + Number((short + this.rate - 1n) / this.rate)
  }
}
export function makeMeter(cfg: Scenario['policer']) {
  const dual = cfg.type === 'trTCM'
  const committed = new Bucket(cfg.rate, cfg.burst),
    other = new Bucket(dual ? cfg.peak : cfg.rate, cfg.extra)
  return (t: number, size: number) => {
    committed.refill(t, dual ? undefined : other)
    if (dual) other.refill(t)
    const before = [committed.credit, other.credit].map((n) => n.toFixed(1))
    const color = dual && !other.covers(size) ? 2 : committed.covers(size) ? 0 : other.covers(size) ? 1 : 2
    if (color === 0) committed.charge(size)
    if (color === 1 || (dual && color === 0)) other.charge(size)
    return {
      color,
      reason: `${cfg.type} · ${size} B · committed / ${dual ? 'peak' : 'excess'} ${before.join(' / ')} → ${committed.credit.toFixed(1)} / ${other.credit.toFixed(1)} B`,
    }
  }
}

export function makeAQM(q: Queue, output: number) {
  let avg = 0,
    idle = 0,
    idleAverage = 0
  const counts = [-1, -1, -1]
  return {
    empty(t: number) {
      idle = t
      idleAverage = avg
    },
    admit(t: number, depth: number, p: Packet, color: number, random: () => number) {
      const cost = q.unit === 'bytes' ? p.size : 1
      const overflow = depth + cost > q.limit
      const info = `${depth} + ${cost} / ${q.limit} ${q.unit}`
      if (q.aqm === 'Tail drop') return { drop: overflow ? 'Tail drop' : '', reason: info, avg: depth }
      avg = depth
        ? avg * (1 - q.alpha) + depth * q.alpha
        : idleAverage * (1 - q.alpha) ** Math.floor(((t - idle) * output) / (1500 * 8000))
      const idx =
        q.aqm === 'RED'
          ? 0
          : q.basis === 'Meter color'
            ? color
            : inList(p.dscp, q.red)
              ? 2
              : inList(p.dscp, q.yellow)
                ? 1
                : 0
      const { min, max, prob } = q.curves[idx]
      const forced = avg >= max
      const details = `${q.aqm} profile ${idx + 1}: average ${avg.toFixed(3)}, thresholds ${min}–${max}`
      let decision = '',
        draw = ''
      if (avg < min) counts[idx] = -1
      else if (forced) {
        decision = `${q.aqm} forced`
        counts[idx] = 0
      } else {
        const base = ((prob / 100) * (avg - min)) / (max - min)
        const den = 1 - ++counts[idx] * base
        const chance = den <= 0 ? 1 : Math.min(1, base / den),
          sample = random()
        draw = ` · p=${chance.toFixed(4)}, draw=${sample.toFixed(4)}`
        if (sample < chance) {
          counts[idx] = 0
          if (q.ecn && p.ecn && !overflow) {
            p.ecn = 3
            draw += ' · CE marked'
          } else decision = `${q.aqm} early`
        }
      }
      return { drop: overflow ? 'Tail drop' : decision, reason: `${info} · ${details}${draw}`, avg }
    },
  }
}

export function scheduler(type: Scenario['scheduler'], queues: Queue[]) {
  let cursor = 0,
    remaining = 0,
    continuing = false
  const deficits = queues.map(() => 0)
  return (sizes: number[], eligible: boolean[], last: boolean[]) => {
    if (type === 'SP') {
      const i = queues.reduce(
        (best, q, j) => (eligible[j] && (best < 0 || q.rank < queues[best].rank) ? j : best),
        -1,
      )
      return { i, why: `rank ${queues[i].rank} (lowest wins)` }
    }
    for (;;) {
      const i = cursor,
        q = queues[i]
      const next = () => {
        cursor = (cursor + 1) % queues.length
        remaining = 0
        continuing = false
      }
      if (!sizes[i]) deficits[i] = 0
      if (!eligible[i]) {
        next()
        continue
      }
      if (type === 'DRR') {
        if (!continuing) deficits[i] += q.quantum
        if (deficits[i] < sizes[i]) {
          next()
          continue
        }
        deficits[i] -= sizes[i]
        continuing = true
        if (last[i]) {
          deficits[i] = 0
          next()
        }
        return { i, why: `quantum ${q.quantum} B · ${deficits[i]} B credit left` }
      }
      if (!remaining) remaining = type === 'WRR' ? q.weight : 1
      remaining--
      const why = type === 'WRR' ? `weight ${q.weight} · ${remaining} slots left` : 'one packet per visit'
      if (!remaining || last[i]) next()
      return { i, why }
    }
  }
}
