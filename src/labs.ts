import { blank, newFlow, packetFor, queue, rule, type Scenario } from './model.ts'

export const labs = [
  'Voice vs Bulk TCP',
  'QoS off vs on',
  'SP vs WRR',
  'WRR weights',
  'Police vs shape',
  'Tail drop vs WRED',
  'DSCP vs PCP',
  'Trust boundary',
  'Three competing flows',
  'Priority starvation',
]

export function experiment(i: number, b = false): Scenario {
  const s = blank()
  s.name = labs[i]
  s.mode = 'Simultaneous'
  s.flows = [newFlow(0, [0]), newFlow(1, [3])]
  s.qos = b || i > 1
  function adjust(f: number, changes: Partial<ReturnType<typeof packetFor>>) {
    const m = s.flows[f].members[0]
    m.override = { ...packetFor(s, m), ...changes }
  }
  if (i === 1) {
    s.flows.push(newFlow(2, [1]))
    s.classes[0].mark = 34
    s.policer.enabled = b
  }
  if ([2, 3, 9].includes(i)) {
    adjust(0, { pps: 7000 })
    s.flows.forEach((f) => (f.duration = 2))
    if (i === 3) adjust(1, { size: 200, pps: 7000 })
    if (i === 3) s.flows.forEach((f) => (f.duration = 1))
    s.scheduler = i === 3 || (i === 2 && b) ? 'WRR' : 'SP'
    if (i === 3 && b) s.queues[0].weight = 3
    if (i === 9 && b) s.queues[0].shaper.enabled = true
  }
  if (i === 4) {
    s.policer.enabled = !b
    s.shaper.enabled = b
    s.policer.actions[1].mode = 'Drop'
  }
  if (i === 5) {
    adjust(0, { dscp: 14, ecn: 2 })
    s.queues[1].aqm = b ? 'WRED' : 'Tail drop'
    s.queues[1].basis = 'DSCP'
  }
  if (i === 6) {
    adjust(0, { vlan: 20, pcp: 0 })
    adjust(1, { vlan: 20, pcp: 5 })
    s.classes[0] = rule('Priority', 0, '46')
    if (b) s.classes[0].conditions = [{ field: 'PCP', value: '5' }]
  }
  if (i === 7) {
    s.trust = b ? 'Untrusted' : 'DSCP'
    s.classes[0].conditions = [{ field: 'Priority', value: '5' }]
  }
  if (i === 8) {
    s.flows.push(newFlow(2, [1]))
    s.queues.push(queue(2))
    s.classes.splice(1, 0, rule('Video', 2, '24'))
    s.scheduler = b ? 'DRR' : 'RR'
  }
  return s
}
