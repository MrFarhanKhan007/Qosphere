import { z } from 'zod'

export const capacity = 20000
export const second = 1e9
export const packetOffset = (ordinal: number, pps: number) => Math.round((ordinal * second) / pps)
export const kinds = ['Voice', 'Video', 'BGP', 'TCP', 'DNS', 'UDP', 'ICMP'] as const
export const titles = {
  Voice: 'RTP Voice',
  Video: 'RTP Video',
  BGP: 'BGP Keepalive',
  TCP: 'Bulk TCP',
  DNS: 'DNS Query',
  UDP: 'UDP',
  ICMP: 'ICMP Echo',
}
export const schedulers = ['SP', 'RR', 'WRR', 'DRR'] as const
export const fields = [
  'DSCP',
  'Precedence',
  'PCP',
  'Priority',
  'Protocol',
  'Src IP',
  'Dst IP',
  'Src MAC',
  'Dst MAC',
  'Src port',
  'Dst port',
  'TCP flags',
  'VLAN',
  'EtherType',
  'ICMP type',
  'ICMP code',
  'Ingress',
  'Logical interface',
  'Fragmented',
] as const
export const colors = ['Green', 'Yellow', 'Red'] as const
export const codepoints: Record<number, string> = {
  0: 'BE',
  8: 'CS1',
  10: 'AF11',
  12: 'AF12',
  14: 'AF13',
  16: 'CS2',
  18: 'AF21',
  20: 'AF22',
  22: 'AF23',
  24: 'CS3',
  26: 'AF31',
  28: 'AF32',
  30: 'AF33',
  32: 'CS4',
  34: 'AF41',
  36: 'AF42',
  38: 'AF43',
  40: 'CS5',
  46: 'EF',
  48: 'CS6',
  56: 'CS7',
}
export const ds = (v: number) => (codepoints[v] ? `${codepoints[v]} (${v})` : String(v))
const int = (min: number, max: number) => z.int().min(min).max(max)
const name = z.string().trim().min(1).max(42)
const mac = z.string().regex(/^([\da-f]{2}:){5}[\da-f]{2}$/i, 'Use six hexadecimal pairs')
const rate = z.number().min(0.001).max(10000)
const packetSchema = z.strictObject({
  name,
  kind: z.enum(kinds),
  pps: z.number().min(0.001).max(100000),
  size: int(28, 1500),
  src: z.union([z.ipv4(), z.ipv6()]),
  dst: z.union([z.ipv4(), z.ipv6()]),
  srcMac: mac,
  dstMac: mac,
  sport: int(1, 65535),
  dport: int(1, 65535),
  ttl: int(1, 255),
  dscp: int(0, 63),
  ecn: int(0, 3),
  vlan: int(0, 4094),
  pcp: int(0, 7),
  flags: int(0, 255),
})
export type Packet = z.infer<typeof packetSchema>
export const v6 = (p: Packet) => p.src.includes(':')
export const tcp = (p: Packet) => p.kind === 'TCP' || p.kind === 'BGP'
export const protocol = (p: Packet) =>
  tcp(p) ? 'TCP' : p.kind === 'ICMP' ? (v6(p) ? 'ICMPv6' : 'ICMP') : 'UDP'
export const ipSize = (p: Packet) => (v6(p) ? 40 : 20)
export function fixedSize(p: Packet) {
  const bytes = { Voice: 180, Video: 1326, BGP: 39, DNS: 37, TCP: 0, UDP: 0, ICMP: 0 }[p.kind]
  return bytes ? ipSize(p) + bytes : 0
}
export function template(kind: Packet['kind']): Packet {
  const [size, pps, dscp, dport] = {
    Voice: [200, 50, 46, 5004],
    Video: [1346, 750, 24, 5006],
    BGP: [59, 1 / 30, 48, 179],
    TCP: [1500, 1000, 0, 443],
    DNS: [57, 1, 0, 53],
    UDP: [512, 100, 0, 9000],
    ICMP: [84, 1, 0, 1],
  }[kind]
  return {
    kind,
    name: titles[kind],
    size,
    pps,
    dscp,
    dport,
    src: '192.0.2.10',
    dst: '198.51.100.10',
    srcMac: '02:00:00:00:01:01',
    dstMac: '02:00:00:00:02:01',
    sport: 50000 + kinds.indexOf(kind),
    ecn: 0,
    vlan: 0,
    pcp: 0,
    ttl: 64,
    flags: 16,
  }
}
export const presets = ['Voice', 'Video', 'BGP', 'TCP', 'DNS'].map((k) => template(k as Packet['kind']))
const flowSchema = z.object({
  name,
  enabled: z.boolean(),
  start: z.number().min(0).max(3600),
  duration: z.number().min(0.001).max(3600),
  members: z.array(z.object({ ref: int(0, 9), override: packetSchema.nullable() })).max(10),
})
export type Flow = z.infer<typeof flowSchema>
export function newFlow(i: number, refs: number[] = []): Flow {
  return {
    name: `Flow ${i + 1}`,
    enabled: true,
    start: 0,
    duration: 5,
    members: refs.map((ref) => ({ ref, override: null })),
  }
}
const bucket = z.object({ enabled: z.boolean(), rate, burst: int(1, 100000000) })
const action = z.object({ mode: z.enum(['Pass', 'Drop', 'Remark']), value: int(0, 63) })
const ruleSchema = z.strictObject({
  name,
  enabled: z.boolean(),
  logic: z.enum(['All', 'Any']),
  conditions: z.array(z.object({ field: z.enum(fields), value: name })).max(12),
  queue: int(-1, 7),
  priority: int(-1, 7),
  police: z.boolean(),
  mark: int(-1, 63),
  pcp: int(-1, 7),
  precedence: int(-1, 7),
  exitMark: int(-1, 63),
  exitPcp: int(-1, 7),
  translate: z.enum(['None', 'DSCP to PCP', 'PCP to DSCP']),
})
export type Rule = z.infer<typeof ruleSchema>
export function rule(name: string, queue: number, match = ''): Rule {
  return {
    name,
    queue,
    enabled: true,
    logic: 'All',
    conditions: match ? [{ field: 'DSCP', value: match }] : [],
    police: true,
    priority: -1,
    mark: -1,
    pcp: -1,
    precedence: -1,
    exitMark: -1,
    exitPcp: -1,
    translate: 'None',
  }
}
const curve = z.object({ min: int(0, 10000000), max: int(1, 10000000), prob: z.number().min(0).max(100) })
const queueSchema = z.strictObject({
  name,
  unit: z.enum(['packets', 'bytes']),
  limit: int(1, 10000000),
  rank: int(0, 7),
  weight: int(1, 100),
  quantum: int(1, 1000000),
  shaper: bucket,
  aqm: z.enum(['Tail drop', 'RED', 'WRED']),
  ecn: z.boolean(),
  alpha: z.number().min(0.00001).max(1),
  curves: z.array(curve).length(3),
  basis: z.enum(['Meter color', 'DSCP']),
  yellow: z.string().max(128),
  red: z.string().max(128),
})
export type Queue = z.infer<typeof queueSchema>
export function queue(i: number): Queue {
  return {
    name: `Q${i}`,
    unit: 'packets',
    limit: 64,
    rank: i,
    weight: 1,
    quantum: 1500,
    shaper: { enabled: false, rate: 5, burst: 3000 },
    aqm: 'Tail drop',
    ecn: false,
    alpha: 0.1,
    basis: 'Meter color',
    yellow: '12,20,28,36',
    red: '14,22,30,38',
    curves: [
      { min: 24, max: 56, prob: 10 },
      { min: 16, max: 40, prob: 35 },
      { min: 8, max: 24, prob: 60 },
    ],
  }
}
export const schema = z.strictObject({
  version: z.literal(1),
  name,
  seed: int(0, 4294967295),
  mode: z.enum(['Playlist', 'Simultaneous']),
  passes: int(0, 1000),
  flows: z.array(flowSchema).min(1).max(3),
  custom: z.array(packetSchema).max(5),
  input: rate,
  output: rate,
  delay: z.number().min(0).max(1000),
  qos: z.boolean(),
  trust: z.enum(['DSCP', 'PCP', 'Untrusted']),
  trustMap: z.array(int(0, 7)).length(64),
  pcpMap: z.array(int(0, 7)).length(8),
  classes: z.array(ruleSchema).min(1).max(16),
  dscpToPcp: z.array(int(0, 7)).length(64),
  pcpToDscp: z.array(int(0, 63)).length(8),
  mapping: z.enum(['Priority', 'DSCP', 'PCP']),
  map: z.object({
    Priority: z.array(int(0, 7)).length(8),
    DSCP: z.array(int(0, 7)).length(64),
    PCP: z.array(int(0, 7)).length(8),
  }),
  scheduler: z.enum(schedulers),
  queues: z.array(queueSchema).min(1).max(8),
  shaper: bucket,
  policer: bucket.extend({
    type: z.enum(['srTCM', 'trTCM']),
    peak: rate,
    extra: int(1, 100000000),
    actions: z.array(action).length(3),
  }),
})
export type Scenario = z.infer<typeof schema>
export type Condition = Rule['conditions'][number]
export function blank(): Scenario {
  return {
    version: 1,
    name: 'New lab',
    seed: 42,
    mode: 'Playlist',
    passes: 1,
    flows: [newFlow(0, [0])],
    custom: [],
    input: 100,
    output: 10,
    delay: 1,
    qos: false,
    trust: 'DSCP',
    trustMap: Array.from({ length: 64 }, (_, i) => i >> 3),
    pcpMap: [0, 1, 2, 3, 4, 5, 6, 7],
    classes: [rule('Voice', 0, '46'), rule('Default', 1)],
    mapping: 'Priority',
    dscpToPcp: Array.from({ length: 64 }, (_, i) => i >> 3),
    pcpToDscp: [0, 8, 16, 24, 32, 40, 48, 56],
    map: { Priority: Array(8).fill(1), DSCP: Array(64).fill(1), PCP: Array(8).fill(1) },
    scheduler: 'SP',
    queues: [queue(0), queue(1)],
    shaper: { enabled: false, rate: 5, burst: 3000 },
    policer: {
      enabled: false,
      type: 'srTCM',
      rate: 5,
      burst: 3000,
      peak: 8,
      extra: 1500,
      actions: [
        { mode: 'Pass', value: 0 },
        { mode: 'Remark', value: 10 },
        { mode: 'Drop', value: 0 },
      ],
    },
  }
}
export function packetFor(s: Scenario, m: Flow['members'][number]) {
  return m.override ?? [...presets, ...s.custom][m.ref]
}
export const wireBytes = (p: Packet) => Math.max(64, p.size + 18 + (p.vlan ? 4 : 0)) + 20
export function windows(s: Scenario) {
  let endNs = 0
  return s.flows.flatMap((f, i) => {
    if (!f.enabled) return []
    const startNs = s.mode === 'Playlist' ? endNs : Math.round(f.start * second)
    endNs = startNs + Math.round(f.duration * second)
    return [
      { i, start: startNs / second, end: endNs / second, packets: f.members.map((m) => packetFor(s, m)) },
    ]
  })
}
// The last candidate can round onto the excluded end of a generation window.
function packetCount(durationNs: number, pps: number) {
  const last = Math.floor((durationNs * pps) / second)
  return last + Number(packetOffset(last, pps) < durationNs)
}
export function preview(s: Scenario) {
  const list = windows(s)
  const loads = list.map((w) =>
    list.filter((r) => w.start >= r.start && w.start < r.end).flatMap((r) => r.packets),
  )
  return {
    mbps: Math.max(0, ...loads.map((ps) => ps.reduce((n, p) => n + (p.pps * p.size * 8) / 1e6, 0))),
    wire: Math.max(0, ...loads.map((ps) => ps.reduce((n, p) => n + (p.pps * wireBytes(p) * 8) / 1e6, 0))),
    count: list.reduce(
      (n, w) =>
        n + w.packets.reduce((a, p) => a + packetCount(Math.round(s.flows[w.i].duration * second), p.pps), 0),
      0,
    ),
    seconds: Math.max(0, ...list.map((w) => w.end)),
  }
}
export function inList(v: number, text: string) {
  return text.split(',').some((a) => {
    const [l, h = l] = a.trim().split('-').map(Number)
    return v >= l && v <= h
  })
}
const ipMatch = z.union([z.ipv4(), z.ipv6(), z.cidrv4(), z.cidrv6()])
export function conditionValid({ field, value }: Condition) {
  if (field.endsWith('IP')) return ipMatch.safeParse(value).success
  if (field.endsWith('MAC')) return mac.safeParse(value).success
  if (field === 'Protocol') return /^(TCP|UDP|ICMP|ICMPv6)$/i.test(value)
  if (field === 'Fragmented') return /^(yes|no)$/i.test(value)
  if (field === 'Ingress') return value === 'in0'
  if (field === 'Logical interface')
    return value === 'in0' || (/^in0\.[1-9]\d{0,3}$/.test(value) && Number(value.slice(4)) <= 4094)
  const max =
    field === 'DSCP'
      ? 63
      : ['PCP', 'Priority', 'Precedence'].includes(field)
        ? 7
        : field === 'VLAN'
          ? 4094
          : field.startsWith('ICMP') || field === 'TCP flags'
            ? 255
            : 65535
  return value.split(',').every((t) => {
    const [lo, hi = lo] = t.trim().split('-').map(Number)
    return /^\d+(-\d+)?$/.test(t.trim()) && lo <= hi && hi <= max
  })
}
export function validate(input: unknown): Scenario {
  const parsed = schema.safeParse(input)
  if (!parsed.success) {
    const e = parsed.error.issues[0]
    throw Error(`${e.path.join(' / ')}: ${e.message}`)
  }
  const s = parsed.data
  const fail = (message: string) => {
    throw Error(message)
  }
  if (!s.flows.some((f) => f.enabled)) fail('Enable at least one flow.')
  const all = [...s.custom]
  for (const f of s.flows) {
    if (f.enabled && !f.members.length) fail(`${f.name}: add a packet or disable this flow.`)
    for (const m of f.members) {
      if (m.ref >= 5 + s.custom.length) fail(`${f.name}: missing template.`)
      all.push(packetFor(s, m))
    }
  }
  for (const p of all) {
    if (v6(p) !== p.dst.includes(':')) fail(`${p.name}: IP families must match.`)
    if ((fixedSize(p) && fixedSize(p) !== p.size) || p.size < ipSize(p) + (tcp(p) ? 20 : 8))
      fail(`${p.name}: invalid IP size for its headers.`)
    if (p.kind === 'BGP' && (p.pps > 1 || p.dport !== 179 || p.flags !== 16))
      fail('BGP requires TCP ACK to 179 and at most one keepalive per second.')
    if (p.kind === 'DNS' && p.dport !== 53) fail('DNS requires UDP destination 53.')
  }
  const load = preview(s)
  if (load.count * Math.max(1, s.passes) > capacity)
    fail(`Trace limit: ${capacity.toLocaleString()} packets. Reduce duration, rate or repetitions.`)
  if (s.passes && load.seconds * s.passes > 86400) fail('Limit finite runs to 24 virtual hours.')
  const maxSize = Math.max(...windows(s).flatMap((w) => w.packets.map((p) => p.size)))
  for (const [i, r] of s.classes.entries()) {
    const last = i === s.classes.length - 1
    if (last ? !r.enabled || r.conditions.length > 0 : !r.conditions.length)
      fail('Only the final, enabled default class can be unconditional.')
    for (const c of r.conditions)
      if (!conditionValid(c)) fail(`${r.name}: invalid ${c.field} value "${c.value}".`)
    if (r.queue >= s.queues.length) fail(`${r.name}: selected queue is missing.`)
    if (r.mark >= 0 && r.precedence >= 0) fail(`${r.name}: choose DSCP or precedence, not both.`)
  }
  if (Object.values(s.map).some((map) => map.some((q) => q >= s.queues.length)))
    fail('Resolve missing queue mappings.')
  if (s.policer.type === 'trTCM' && s.policer.peak < s.policer.rate) fail('PIR must be at least CIR.')
  if (s.qos && [s.shaper, ...s.queues.map((q) => q.shaper)].some((b) => b.enabled && b.burst < maxSize))
    fail(`Shaper burst must hold the largest packet (${maxSize} bytes).`)
  for (const q of s.queues) {
    if (
      q.aqm !== 'Tail drop' &&
      q.curves.slice(0, q.aqm === 'RED' ? 1 : 3).some((c) => c.min >= c.max || c.max > q.limit)
    )
      fail(`${q.name}: require min < max <= limit.`)
    if (
      q.aqm === 'WRED' &&
      q.basis === 'DSCP' &&
      [q.red, q.yellow].some((value) => !conditionValid({ field: 'DSCP', value }))
    )
      fail(`${q.name}: invalid WRED DSCP list.`)
  }
  return s
}
