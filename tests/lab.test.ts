import test from 'node:test'
import assert from 'node:assert/strict'
import {
  blank,
  capacity,
  conditionValid,
  newFlow,
  presets,
  preview,
  queue,
  template,
  validate,
  windows,
} from '../src/model.ts'
import { encode } from '../src/packets.ts'
import { simulate, second } from '../src/engine.ts'
import { classify, makeAQM, makeMeter, scheduler } from '../src/qos.ts'
import { experiment, labs } from '../src/labs.ts'
import { Trace } from '../src/trace.ts'

test('preview and generation agree on nanosecond-rounded window boundaries', () => {
  const s = blank()
  s.flows[0].members[0].override = template('UDP')
  for (const [duration, expected] of [
    [0.0100000001, 1],
    [0.0100000009, 2],
    [0.0199999999, 2],
  ]) {
    s.flows[0].duration = duration
    assert.equal(preview(s).count, expected)
    assert.equal([...simulate(s)].filter((e) => e.source).length, expected)
  }
  s.flows[0].duration = 1.00000000001
  s.flows[0].members[0].override.pps = capacity
  assert.equal(preview(validate(s)).count, capacity)
})

test('physical and logical ingress and IP conditions reject impossible identifiers', () => {
  for (const value of ['9999', '192.0.2/24', '10.0.0.1/33', '2001:db8::/129']) {
    assert.equal(conditionValid({ field: 'Src IP', value }), false, value)
  }
  for (const value of ['2001:db8::/32', '192.0.2.10/24', '::1']) {
    assert.equal(conditionValid({ field: 'Dst IP', value }), true, value)
  }
  assert.equal(conditionValid({ field: 'Ingress', value: 'in0.20' }), false)
  assert.equal(conditionValid({ field: 'Ingress', value: 'in0' }), true)
  for (const value of ['in0.0', 'in0.4095', 'in0.07'])
    assert.equal(conditionValid({ field: 'Logical interface', value }), false)
  assert.equal(conditionValid({ field: 'Logical interface', value: 'in0.4094' }), true)
})

test('a loop stopped at capacity drains exactly the generated prefix, even mid-timestamp', () => {
  const s = blank()
  s.passes = 0
  s.flows = [newFlow(0, [0, 0, 0])]
  const t = new Trace(s)
  for (const event of simulate(s)) {
    if (event.id > capacity) break
    t.append([event])
  }
  t.seek(t.events.length)
  const { at, count } = t.stopPosition
  assert.equal(count, capacity)
  let sent = 0,
    complete = 0
  for (const event of simulate(s, at, count)) {
    if (event.source) sent++
    if (event.stage === 'Receive' || event.stage === 'Drop') complete++
  }
  assert.deepEqual([sent, complete], [capacity, capacity])
})

test('playlist uses half-open windows, reuses mixed templates and skips muted flows on repeat', () => {
  const s = blank()
  s.custom = [template('UDP')]
  s.flows = [newFlow(0, [0, 5]), newFlow(1, [2]), newFlow(2, [5])]
  s.flows.forEach((f) => (f.duration = 0.02))
  s.flows[1].enabled = false
  s.passes = 2
  const events = [...simulate(s)]
  assert.deepEqual(
    events.filter((e) => e.source).map((e) => [e.t / 1e6, e.source!.flow]),
    [
      [0, 0],
      [0, 0],
      [10, 0],
      [20, 2],
      [30, 2],
      [40, 0],
      [40, 0],
      [50, 0],
      [60, 2],
      [70, 2],
    ],
  )
  s.passes = 0
  const stop = [...simulate(s, 0.045 * second)]
  assert.equal(stop.filter((e) => e.stage === 'Receive').length, 7)
  assert.equal(stop.find((e) => e.stage === 'End')!.t, 45000000)
  s.mode = 'Simultaneous'
  assert.deepEqual(
    windows(s).map((w) => w.start),
    [0, 0],
  )
  s.flows.push(newFlow(3))
  assert.throws(() => validate(s), /flows/)
  s.flows.pop()
  s.custom = Array(6).fill(template('UDP'))
  assert.throws(() => validate(s), /custom/)
})

test('Ethernet and IPv4 templates contain actual application data and valid header sums', () => {
  for (const p of presets) {
    const f = encode(p, 0, 1)
    assert.equal(f.length, p.size + 14)
    assert.equal(f[12], 8)
    let sum = 0
    for (let i = 14; i < 34; i += 2) sum += f[i] * 256 + f[i + 1]
    assert.equal(sum % 65535, 0)
    let transport = f[23] + p.size - 20
    for (let i = 26; i < f.length; i += 2) transport += f[i] * 256 + (f[i + 1] ?? 0)
    assert.equal(transport % 65535, 0)
  }
  const bgp = encode(template('BGP'), 0, 3)
  assert.deepEqual([...bgp.slice(-19)], [...Array(16).fill(255), 0, 19, 4])
  const dns = encode(template('DNS'), 0, 2)
  assert.equal(Buffer.from(dns.slice(-17)).toString('hex'), '076578616d706c6503636f6d0000010001')
  const voice = encode(template('Voice'), 1, 2)
  assert.equal(new DataView(voice.buffer).getUint32(46), 160)
  const video = encode(template('Video'), 29, 3)
  assert.equal(video[43], 240)
  assert.equal(new DataView(video.buffer).getUint16(58), 116)
})

test('classification handles absent tags, IPv6 CIDRs, port groups and first match', () => {
  const s = blank(),
    p = template('UDP')
  p.src = '2001:db8:1::9'
  p.dst = '2001:db8:2::2'
  s.classes[0].conditions = [
    { field: 'PCP', value: '0' },
    { field: 'Src IP', value: '2001:db8:1::/64' },
    { field: 'Dst port', value: '8000,8999-9010' },
  ]
  assert.equal(classify(s, p).i, 1)
  p.vlan = 10
  assert.equal(classify(s, p).i, 0)
  s.classes[0].conditions[1].value = '192.0.2.0/24'
  assert.equal(classify(s, p).i, 1)
  s.classes[0].logic = 'Any'
  assert.equal(classify(s, p).i, 0)
  assert.equal(encode({ ...p, size: 512 }, 0, 1)[18] >> 4, 6)
})

test('srTCM refills committed first while trTCM charges peak for green and yellow', () => {
  const cfg = { ...blank().policer, rate: 0.008, peak: 0.016, burst: 1000, extra: 1500 }
  const sr = makeMeter(cfg),
    tr = makeMeter({ ...cfg, type: 'trTCM' })
  assert.deepEqual(
    [sr(0, 1000), sr(0, 1500), sr(0, 1), sr(second, 1000), sr(second, 1)].map((x) => x.color),
    [0, 1, 2, 0, 2],
  )
  assert.deepEqual(
    [tr(0, 1000), tr(0, 500), tr(0, 1), tr(second / 2, 501), tr(second / 2, 500)].map((x) => x.color),
    [0, 1, 2, 1, 2],
  )
})

test('ingress marking translates before queue lookup and preserves packet identity and ECN', () => {
  const s = blank()
  s.qos = true
  s.flows[0].duration = 0.01
  s.flows[0].members[0].override = { ...template('Voice'), vlan: 20, ecn: 2 }
  s.classes[0].mark = 34
  s.classes[0].translate = 'DSCP to PCP'
  s.classes[0].exitMark = 26
  s.classes[0].queue = -1
  s.dscpToPcp[34] = 6
  s.mapping = 'PCP'
  s.map.PCP[6] = 0
  const events = [...simulate(s)].filter((e) => e.id === 1)
  assert.equal(events[0].source!.packet.dscp, 46)
  assert.equal(events.find((e) => e.stage === 'Queue')!.q, 0)
  const frame = events.find((e) => e.stage === 'Transmit')!.header!
  assert.deepEqual([frame.dscp, frame.pcp, frame.ecn, frame.ttl], [26, 6, 2, 63])
  assert.equal(events.at(-1)!.stage, 'Receive')
})

test('all four conditioning combinations have independent effects, including across flow boundaries', () => {
  const s = blank()
  s.qos = true
  s.input = 1000
  s.output = 1000
  s.flows = [newFlow(0, [0]), newFlow(1, [0])]
  s.flows.forEach((f) => (f.duration = 0.04))
  s.policer.rate = 0.008
  s.policer.burst = 200
  s.policer.extra = 200
  s.shaper.rate = 0.008
  s.shaper.burst = 200
  for (const police of [false, true])
    for (const shape of [false, true]) {
      s.policer.enabled = police
      s.shaper.enabled = shape
      const events = [...simulate(s)]
      assert.equal(events.filter((e) => e.label === 'Policer').length, police ? 2 : 0)
      const tx = events.filter((e) => e.stage === 'Transmit')
      assert.equal(tx[1].header!.dscp, police ? 10 : 46)
      assert.equal(tx[1].t - tx[0].t, (shape ? 200 : 20) * 1e6)
      assert.equal(
        events.some((e) => e.stage === 'Shape'),
        shape,
      )
    }
})

test('SP, RR, packet WRR and byte DRR give distinct expected departures', () => {
  const q = [queue(0), queue(1)]
  q[0].weight = 3
  function order(kind: 'SP' | 'RR' | 'WRR' | 'DRR') {
    const choose = scheduler(kind, q)
    return Array.from({ length: 8 }, () => choose([500, 1500], [true, true], [false, false]).i)
  }
  assert.deepEqual(order('SP'), [0, 0, 0, 0, 0, 0, 0, 0])
  assert.deepEqual(order('RR'), [0, 1, 0, 1, 0, 1, 0, 1])
  assert.deepEqual(order('WRR'), [0, 0, 0, 1, 0, 0, 0, 1])
  q[0].quantum = 750
  assert.deepEqual(order('DRR'), [0, 1, 0, 0, 1, 0, 1, 0])
})

test('WRED uses marked profiles, distinguishes CE and tail loss and decays while idle', () => {
  const q = queue(0)
  q.aqm = 'WRED'
  q.basis = 'DSCP'
  q.ecn = true
  q.alpha = 1
  const a = makeAQM(q, 10),
    p = template('TCP')
  p.dscp = 14
  p.ecn = 2
  assert.equal(a.admit(0, 16, p, 0, () => 0.1).drop, '')
  assert.equal(p.ecn, 3)
  p.ecn = 0
  assert.equal(a.admit(1, 16, p, 0, () => 0.1).drop, 'WRED early')
  assert.equal(a.admit(2, 24, p, 0, () => 0.9).drop, 'WRED forced')
  assert.equal(a.admit(3, 64, p, 0, () => 0.1).drop, 'Tail drop')
  a.empty(4)
  assert.equal(a.admit(second, 0, p, 0, () => 0.1).avg, 0)
})

test('guided playback waits for missing batches, moves past drops and finishes the drain', () => {
  const s = blank()
  s.custom = [{ ...template('UDP'), ttl: 1 }]
  s.flows = [{ ...newFlow(0, [5, 0]), duration: 0.011 }]
  const trace = new Trace(s)
  const events = [...simulate(s)]
  const split = events.findIndex((e) => e.stage === 'Drop')
  trace.append(events.slice(0, split))
  trace.seek(split)
  assert.equal(trace.nextGuided(1), undefined)
  trace.append(events.slice(split))
  trace.done = true
  assert.equal(trace.nextGuided(1), split)
  trace.seek(split + 1)
  const next = trace.nextGuided(1)!
  assert.equal(events[next].stage, 'Generate')
  assert.equal(events[next].id, 3)
  while (!trace.complete) {
    const target = trace.nextGuided(trace.state.lastId)!
    assert.ok(target >= trace.cursor)
    trace.seek(target + 1)
  }
  assert.equal(trace.state.total.rx, 1)
  assert.equal(trace.state.total.drops, 2)
})

test('checkpoint replay restores queue state, terminal accounting and determinism', () => {
  const s = experiment(5, true),
    t = new Trace(s)
  t.append([...simulate(s)])
  t.seek(22345)
  const snap = structuredClone(t.state)
  t.seek(t.events.length)
  assert.equal(t.state.total.rx + t.state.total.drops, t.state.total.sent)
  assert.equal(t.state.active.size, 0)
  t.seek(22345)
  assert.deepEqual(t.state, snap)
  const repeated = [...simulate(s)]
  assert.deepEqual(
    repeated.filter((e) => e.stage === 'Drop'),
    t.events.filter((e) => e.stage === 'Drop'),
  )
})

test('all experiment pairs change delivery or treatment without altering the offered traffic', () => {
  for (const [i, name] of labs.entries()) {
    function run(b: boolean) {
      const inputs = [],
        outputs = []
      let lastEnd = 0
      for (const e of simulate(experiment(i, b))) {
        if (e.source) inputs.push([e.t, e.source.flow, e.source.packet.size])
        if (e.stage === 'Drop' || e.stage === 'Receive') outputs.push([e.id, e.t, e.label])
        if (e.stage === 'Transmit') {
          assert.ok(e.t >= lastEnd)
          lastEnd = e.end! - 1e6
        }
      }
      assert.equal(new Set(outputs.map((o) => o[0])).size, inputs.length)
      assert.equal(outputs.length, inputs.length)
      return { inputs, outputs }
    }
    const a = run(false),
      b = run(true)
    assert.deepEqual(a.inputs, b.inputs, name)
    assert.notDeepEqual(a.outputs, b.outputs, name)
  }
})
