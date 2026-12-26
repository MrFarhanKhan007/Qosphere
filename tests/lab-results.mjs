// Export measurements only. The Tcl suite defines pass/fail and comparison tolerances.
import { simulate } from '../src/engine.ts'
import { experiment, labs } from '../src/labs.ts'
import { blank, newFlow, template } from '../src/model.ts'
import { Trace } from '../src/trace.ts'

function measure(name, scenario, cutoff, packetLimit) {
  const trace = new Trace(scenario)
  trace.append([...simulate(scenario, cutoff, packetLimit)])
  trace.seek(trace.events.length)
  const { total, flows, queues, reasons, active, drain } = trace.state
  const output = {
    sent: total.sent,
    received: total.rx,
    lost: total.drops,
    ce: total.ce,
    tail: reasons.get('Tail drop') ?? 0,
    police: reasons.get('Policer') ?? 0,
    early: reasons.get('WRED early') ?? 0,
    forced: reasons.get('WRED forced') ?? 0,
    expired: reasons.get('TTL expired') ?? 0,
    unrouted: reasons.get('No route') ?? 0,
    waiting: queues.reduce((n, q) => n + q.ids.size, 0),
    flying: active.size,
    peak: Math.max(...queues.map((q) => q.peak)),
    drain,
    end: trace.end,
    starts: [],
    shaped: 0,
    marked: 0,
    terminals: 0,
    unordered: 0,
  }
  flows.forEach((flow, i) => {
    output[`sent${i}`] = flow.sent
    output[`rx${i}`] = flow.rx
    output[`delay${i}`] = flow.rx ? flow.latency / flow.rx : 'NA'
    output[`tx${i}`] = 0
    output[`bytes${i}`] = 0
  })
  const finished = new Set()
  let previous = 0
  for (const e of trace.events) {
    if (e.t < previous) output.unordered++
    previous = e.t
    if (e.stage === 'Flow') output.starts.push(`${e.flow + 1}@${e.t / 1e6}`)
    if (e.stage === 'Drop' || e.stage === 'Receive') {
      finished.add(e.id)
      output.terminals++
    }
    if (e.stage === 'Shape' && e.until !== undefined) output.shaped++
    if (e.stage !== 'Transmit') continue
    const { flow, packet } = trace.paths[e.id].source
    output[`queue${flow}`] ??= e.q
    if (packet.dscp !== e.header.dscp) output.marked++
    // Count service during contention separately from the final queue drain.
    if (e.t < drain) {
      output[`tx${flow}`]++
      output[`bytes${flow}`] += packet.size
    }
  }
  output.unique = finished.size
  output.starts = output.starts.join(',')
  console.log([name, ...Object.entries(output).flat()].join('\t'))
}

labs.forEach((_, i) => {
  measure(`${i}A`, experiment(i))
  measure(`${i}B`, experiment(i, true))
})

const playlist = blank()
playlist.custom = [template('UDP')]
playlist.flows = [newFlow(0, [0, 5]), newFlow(1, [2, 5]), newFlow(2, [4])]
playlist.flows.forEach((f) => (f.duration = 0.1))
playlist.passes = 2
measure('playlist', playlist)
playlist.passes = 0
measure('stop', playlist, 450_000_000)
playlist.passes = 1
playlist.mode = 'Simultaneous'
playlist.flows[2].start = 0.05
measure('overlap', playlist)
measure('partial-start', playlist, 1, 1)

const routes = blank()
routes.custom = [
  { ...template('UDP'), ttl: 1 },
  { ...template('UDP'), dst: '224.0.0.5' },
]
routes.flows = [{ ...newFlow(0, [0, 5, 6]), duration: 0.001 }]
measure('routes', routes)

const congested = blank()
congested.qos = true
congested.output = 1
congested.flows = [{ ...newFlow(0, [3]), duration: 0.01 }]
const fifo = congested.queues[1]
fifo.unit = 'bytes'
fifo.limit = 3000
measure('bytes', congested)
fifo.aqm = 'RED'
fifo.alpha = 1
fifo.curves[0] = { min: 0, max: 3000, prob: 100 }
congested.flows[0].members[0].override = { ...template('TCP'), ecn: 2 }
fifo.ecn = true
measure('ecn', congested)

for (const police of [false, true]) {
  for (const shape of [false, true]) {
    const s = experiment(4)
    s.policer.enabled = police
    s.shaper.enabled = shape
    s.shaper.rate = 2
    measure(`condition${+police}${+shape}`, s)
  }
}
