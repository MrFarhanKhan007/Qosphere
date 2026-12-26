import { useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  CircuitBoard,
  Gauge,
  Layers,
  Plus,
  Settings2,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import { colors, fields, queue, rule, schedulers, type Scenario, type Rule, type Queue } from './model'
import { Choice, Mark, Modal, Num, Segments, Text, Toggle, type Editor } from './controls'

function Rate({ b, set }: { b: Scenario['shaper']; set: (v: Partial<Scenario['shaper']>) => void }) {
  return (
    <div className="form">
      <Num label="Rate (Mbps)" value={b.rate} set={(rate) => set({ rate })} />
      <Num label="Burst (IP bytes)" value={b.burst} set={(burst) => set({ burst })} />
    </div>
  )
}
function Mapping({
  map,
  set,
  size,
  max,
}: {
  map: number[]
  set: (i: number, v: number) => void
  size: number
  max: number
}) {
  return (
    <div className="form maps">
      {map.slice(0, size).map((v, i) => (
        <Num key={i} label={String(i)} value={v} set={(n) => set(i, n)} max={max} />
      ))}
    </div>
  )
}
function ClassForm({
  r,
  set,
  s,
  last,
  change,
}: {
  r: Rule
  set: (r: Partial<Rule>) => void
  s: Scenario
  last: boolean
  change: Editor['edit']
}) {
  return (
    <>
      <div className="form">
        <Text label="Class name" value={r.name} set={(name) => set({ name })} />
        <label>
          Queue assignment
          <select value={r.queue} onChange={(e) => set({ queue: +e.target.value })}>
            <option value={-1}>Use mapping</option>
            {s.queues.map((q, i) => (
              <option value={i} key={i}>
                Q{i} · {q.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!last && (
        <>
          <div className="row">
            <b>Enabled</b>
            <Toggle label="Class enabled" on={r.enabled} set={(enabled) => set({ enabled })} />
          </div>
          <Choice
            label="Match conditions"
            value={r.logic}
            options={['All', 'Any']}
            set={(logic) => set({ logic })}
          />
          {r.conditions.map((c, i) => {
            const patch = (v: Partial<typeof c>) =>
              set({ conditions: r.conditions.map((o, j) => (j === i ? { ...o, ...v } : o)) })
            return (
              <div className="actions condition" key={i}>
                <Choice label="Field" options={fields} value={c.field} set={(field) => patch({ field })} />
                <Text label="Value" value={c.value} set={(value) => patch({ value })} />
                <button
                  className="icon"
                  aria-label="Remove condition"
                  disabled={r.conditions.length === 1}
                  onClick={() => set({ conditions: r.conditions.filter((_, j) => i !== j) })}
                >
                  <X />
                </button>
              </div>
            )
          })}
          <button
            className="link"
            disabled={r.conditions.length >= 12}
            onClick={() => set({ conditions: [...r.conditions, { field: 'DSCP', value: '46' }] })}
          >
            <Plus />
            Condition
          </button>
          <p className="hint">
            Numbers accept lists and ranges (10,12,20-30). Use IP or CIDR, decimal TCP flag values, protocol
            names, in0 or in0.20. Generated packets are not fragmented.
          </p>
        </>
      )}
      <h3>Class actions</h3>
      <div className="row">
        Apply shared ingress policer
        <Toggle label="Meter this class" on={r.police} set={(police) => set({ police })} />
      </div>
      <div className="form">
        <Mark label="Internal priority" max={7} value={r.priority} set={(priority) => set({ priority })} />
        <Mark
          label="Ingress precedence"
          max={7}
          value={r.precedence}
          set={(precedence) => set({ precedence, mark: -1 })}
        />
        <Mark label="Ingress DSCP" value={r.mark} set={(mark) => set({ mark, precedence: -1 })} />
        <Mark label="Ingress PCP" max={7} value={r.pcp} set={(pcp) => set({ pcp })} />
        <Mark label="Egress DSCP" value={r.exitMark} set={(exitMark) => set({ exitMark })} />
        <Mark label="Egress PCP" max={7} value={r.exitPcp} set={(exitPcp) => set({ exitPcp })} />
      </div>
      <Choice
        label="Translate after ingress marking"
        value={r.translate}
        options={['None', 'DSCP to PCP', 'PCP to DSCP']}
        set={(translate) => set({ translate })}
      />
      {r.translate !== 'None' && (
        <details>
          <summary>Edit shared {r.translate} table</summary>
          {r.translate === 'DSCP to PCP' ? (
            <Mapping
              map={s.dscpToPcp}
              size={64}
              max={7}
              set={(i, v) =>
                change((d) => {
                  d.dscpToPcp[i] = v
                })
              }
            />
          ) : (
            <Mapping
              map={s.pcpToDscp}
              size={8}
              max={63}
              set={(i, v) =>
                change((d) => {
                  d.pcpToDscp[i] = v
                })
              }
            />
          )}
        </details>
      )}
      <p>Ingress marking runs after policing. PCP requires a VLAN tag. No implicit reclassification.</p>
    </>
  )
}
function QueueForm({ q, set }: { q: Queue; set: (v: Partial<Queue>) => void }) {
  return (
    <>
      <div className="form">
        <Text label="Queue name" value={q.name} set={(name) => set({ name })} />
        <Choice
          label="Dedicated FIFO"
          value={q.unit}
          options={['packets', 'bytes']}
          set={(unit) => set({ unit })}
        />
        <Num label={`Limit (${q.unit})`} value={q.limit} set={(limit) => set({ limit })} />
        <Choice
          label="Admission"
          value={q.aqm}
          options={['Tail drop', 'RED', 'WRED']}
          set={(aqm) => set({ aqm })}
        />
      </div>
      {q.aqm !== 'Tail drop' && (
        <>
          <div className="row">
            ECN early marking
            <Toggle label="ECN" on={q.ecn} set={(ecn) => set({ ecn })} />
          </div>
          <Num label="Average depth weight (0–1)" value={q.alpha} set={(alpha) => set({ alpha })} />
          {q.aqm === 'WRED' && (
            <>
              <Choice
                label="Drop precedence"
                options={['Meter color', 'DSCP']}
                value={q.basis}
                set={(basis) => set({ basis })}
              />
              {q.basis === 'DSCP' && (
                <div className="form">
                  <Text label="Yellow DSCPs" value={q.yellow} set={(yellow) => set({ yellow })} />
                  <Text label="Red DSCPs" value={q.red} set={(red) => set({ red })} />
                </div>
              )}
            </>
          )}
          {q.curves.slice(0, q.aqm === 'RED' ? 1 : 3).map((curve, i) => (
            <div key={i}>
              <h3>{q.aqm === 'RED' ? 'RED' : colors[i]} thresholds</h3>
              <div className="form three">
                {(['min', 'max', 'prob'] as const).map((key) => (
                  <Num
                    key={key}
                    label={key === 'prob' ? 'Max P (%)' : key}
                    value={curve[key]}
                    set={(v) => set({ curves: q.curves.map((c, j) => (i === j ? { ...c, [key]: v } : c)) })}
                  />
                ))}
              </div>
            </div>
          ))}
        </>
      )}
      <div className="row">
        <b>Per-queue egress shaper</b>
        <Toggle
          label="Queue shaping"
          on={q.shaper.enabled}
          set={(enabled) => set({ shaper: { ...q.shaper, enabled } })}
        />
      </div>
      {q.shaper.enabled && <Rate b={q.shaper} set={(v) => set({ shaper: { ...q.shaper, ...v } })} />}
    </>
  )
}
const algorithms = {
  SP: 'Strict priority · lower rank wins. Ties use queue order.',
  RR: 'Round robin · one packet per eligible queue.',
  WRR: 'Weighted round robin · packet slots per visit, not a bandwidth guarantee.',
  DRR: 'Deficit round robin · byte credit carried between visits.',
}
const sections = ['Classification', 'Queueing', 'Scheduling'] as const
export function Policy({ s, edit }: Editor) {
  const [tab, show] = useState<(typeof sections)[number]>('Classification')
  const [dialog, open] = useState('')
  const [idx, index] = useState(0)
  const r = s.classes[idx],
    last = idx === s.classes.length - 1,
    p = s.policer
  function change(fn: (d: Scenario) => void) {
    edit((d) => {
      d.qos = true
      fn(d)
    })
  }
  function move(i: number, delta: number) {
    change((d) => {
      const [item] = d.classes.splice(i, 1)
      d.classes.splice(i + delta, 0, item)
    })
    index(i + delta)
  }
  return (
    <>
      <div className="row master">
        <b>Enable QoS</b>
        <Toggle
          label="Enable QoS"
          on={s.qos}
          set={(v) =>
            edit((d) => {
              d.qos = v
            })
          }
        />
      </div>
      {!s.qos && (
        <div className="notice">Baseline FIFO active. Editing a setting enables QoS in the draft.</div>
      )}
      <Segments value={tab} options={sections} set={show} />
      {tab === 'Classification' && (
        <>
          <div className="row">
            <h3>Ingress trust</h3>
            <button className="link" disabled={s.trust === 'Untrusted'} onClick={() => open('Trust mapping')}>
              <Settings2 />
              Map
            </button>
          </div>
          <select
            aria-label="Ingress trust"
            value={s.trust}
            onChange={(e) =>
              change((d) => {
                d.trust = e.target.value as Scenario['trust']
              })
            }
          >
            <option value="DSCP">Trust DSCP</option>
            <option value="PCP">Trust PCP</option>
            <option>Untrusted</option>
          </select>
          <div className="row">
            <h3>Traffic classes</h3>
            <button
              className="link"
              disabled={s.classes.length >= 16}
              onClick={() => {
                index(s.classes.length - 1)
                open('Edit class')
                change((d) => d.classes.splice(-1, 0, rule(`Class ${s.classes.length}`, -1, '0')))
              }}
            >
              <Plus />
              Add class
            </button>
          </div>
          {s.classes.map((c, i) => (
            <button
              className="row card"
              data-guide={`class-${i}`}
              key={i}
              onClick={() => {
                index(i)
                open('Edit class')
              }}
            >
              <span className="sq">
                <Layers />
              </span>
              <span className="grow">
                <b>{c.name}</b>
                <small>
                  {!c.enabled
                    ? 'Disabled'
                    : c.conditions
                        .map((v) => `${v.field} ${v.value}`)
                        .join(c.logic === 'All' ? ' & ' : ' or ') || 'All other packets'}
                </small>
              </span>
              <em>{c.queue < 0 ? 'Map' : `Q${c.queue}`}</em>
              <ChevronRight />
            </button>
          ))}
          <p className="hint">First matching class wins.</p>
        </>
      )}
      {tab === 'Queueing' && (
        <>
          <button className="row card" onClick={() => open('Queue mapping')}>
            <b>{s.mapping} mapping</b>
            <SlidersHorizontal />
          </button>
          <div className="row">
            <h3>Output queues · {s.queues.length}/8</h3>
            <button
              className="link"
              disabled={s.queues.length === 8}
              onClick={() => change((d) => d.queues.push(queue(d.queues.length)))}
            >
              <Plus />
              Queue
            </button>
          </div>
          {s.queues.map((q, i) => (
            <button
              key={i}
              className="row card"
              data-guide={`queue-${i}`}
              onClick={() => {
                index(i)
                open('Edit queue')
              }}
            >
              <em>Q{i}</em>
              <span className="grow">
                <b>
                  {q.name} · {q.aqm}
                </b>
                <small>
                  {q.limit} {q.unit}
                  {q.shaper.enabled ? ` · ${q.shaper.rate} Mbps` : ''}
                </small>
              </span>
              <ChevronRight />
            </button>
          ))}
          <button
            className="link"
            disabled={s.queues.length === 1}
            onClick={() =>
              change((d) => {
                d.queues.pop()
                d.classes.forEach((c) => {
                  if (c.queue === d.queues.length) c.queue = 0
                })
                for (const map of Object.values(d.map))
                  map.forEach((n, i) => {
                    if (n === d.queues.length) map[i] = 0
                  })
              })
            }
          >
            Remove last queue & remap to Q0
          </button>
        </>
      )}
      {tab === 'Scheduling' && (
        <>
          <Choice
            label="Scheduler"
            value={s.scheduler}
            options={schedulers}
            set={(v) =>
              change((d) => {
                d.scheduler = v
              })
            }
          />
          <p>{algorithms[s.scheduler]}</p>
          {s.queues.map((q, i) => {
            const key = s.scheduler === 'DRR' ? 'quantum' : s.scheduler === 'WRR' ? 'weight' : 'rank'
            return (
              <div className="row" key={i}>
                <b>
                  Q{i} · {q.name}
                </b>
                {s.scheduler === 'RR' ? (
                  <em>1 packet</em>
                ) : (
                  <Num
                    label={key === 'quantum' ? 'Quantum (B)' : key}
                    value={q[key]}
                    set={(v) =>
                      change((d) => {
                        d.queues[i][key] = v
                      })
                    }
                  />
                )}
              </div>
            )
          })}
          <p className="hint">Set per-queue rate caps under Queueing.</p>
        </>
      )}
      <hr />
      <h3>Traffic conditioning</h3>
      {(['policer', 'shaper'] as const).map((key, i) => {
        const b = s[key],
          label = i ? 'Egress shaper' : 'Ingress policer'
        return (
          <div className="row conditioner" data-guide={key} key={key}>
            <button className="plain grow" onClick={() => open(label)}>
              {i ? <Gauge /> : <CircuitBoard />}
              <span>
                {label}
                <small>
                  {b.rate} Mbps · {b.burst} B
                </small>
              </span>
              <Settings2 />
            </button>
            <Toggle
              label={label}
              on={b.enabled}
              set={(v) =>
                change((d) => {
                  d[key].enabled = v
                })
              }
            />
          </div>
        )
      })}
      <div className="note">
        <b>Active draft</b>
        <small>
          {s.qos
            ? `${s.queues.length} FIFO queues · ${s.scheduler} · in0 → out0`
            : 'QoS bypass · 1 FIFO · 64 packets'}
        </small>
      </div>
      {dialog && (
        <Modal title={dialog} close={() => open('')}>
          {dialog === 'Edit class' && (
            <>
              <ClassForm
                r={r}
                s={s}
                change={change}
                last={last}
                set={(patch) => change((d) => Object.assign(d.classes[idx], patch))}
              />
              {!last && (
                <div className="actions">
                  <button disabled={!idx} onClick={() => move(idx, -1)}>
                    <ArrowUp />
                    Move up
                  </button>
                  <button disabled={idx >= s.classes.length - 2} onClick={() => move(idx, 1)}>
                    <ArrowDown />
                    Move down
                  </button>
                  <button
                    onClick={() => {
                      open('')
                      change((d) => d.classes.splice(idx, 1))
                    }}
                  >
                    <Trash2 />
                    Delete
                  </button>
                </div>
              )}
            </>
          )}
          {dialog === 'Trust mapping' && (
            <>
              <p>{s.trust} → internal priority (0–7)</p>
              {s.trust === 'DSCP' ? (
                <Mapping
                  map={s.trustMap}
                  size={64}
                  max={7}
                  set={(i, v) =>
                    change((d) => {
                      d.trustMap[i] = v
                    })
                  }
                />
              ) : (
                <Mapping
                  map={s.pcpMap}
                  size={8}
                  max={7}
                  set={(i, v) =>
                    change((d) => {
                      d.pcpMap[i] = v
                    })
                  }
                />
              )}
            </>
          )}
          {dialog === 'Queue mapping' && (
            <>
              <Choice
                label="Map by"
                value={s.mapping}
                options={['Priority', 'PCP', 'DSCP']}
                set={(v) =>
                  change((d) => {
                    d.mapping = v
                  })
                }
              />
              <p>
                Used when the class chooses “Use mapping”. Enter a queue number, 0–{s.queues.length - 1}.
                Missing PCP uses Q0.
              </p>
              <Mapping
                map={s.map[s.mapping]}
                size={s.mapping === 'DSCP' ? 64 : 8}
                max={s.queues.length - 1}
                set={(i, v) =>
                  change((d) => {
                    d.map[d.mapping][i] = v
                  })
                }
              />
            </>
          )}
          {dialog === 'Edit queue' && (
            <QueueForm
              q={s.queues[idx]}
              set={(patch) => change((d) => Object.assign(d.queues[idx], patch))}
            />
          )}
          {dialog === 'Ingress policer' && (
            <>
              <div className="row">
                <b>Shared ingress meter</b>
                <Toggle
                  label="Enable meter"
                  on={p.enabled}
                  set={(v) =>
                    change((d) => {
                      d.policer.enabled = v
                    })
                  }
                />
              </div>
              <Choice
                label="Color-blind meter"
                value={p.type}
                options={['srTCM', 'trTCM']}
                set={(v) =>
                  change((d) => {
                    d.policer.type = v
                  })
                }
              />
              <div className="form">
                <Num
                  label="CIR (Mbps)"
                  value={p.rate}
                  set={(v) =>
                    change((d) => {
                      d.policer.rate = v
                    })
                  }
                />
                <Num
                  label="CBS (bytes)"
                  value={p.burst}
                  set={(v) =>
                    change((d) => {
                      d.policer.burst = v
                    })
                  }
                />
                {p.type === 'trTCM' && (
                  <Num
                    label="PIR (Mbps)"
                    value={p.peak}
                    set={(v) =>
                      change((d) => {
                        d.policer.peak = v
                      })
                    }
                  />
                )}
                <Num
                  label={p.type === 'trTCM' ? 'PBS (bytes)' : 'EBS (bytes)'}
                  value={p.extra}
                  set={(v) =>
                    change((d) => {
                      d.policer.extra = v
                    })
                  }
                />
              </div>
              {p.actions.map((a, i) => (
                <div className="form" key={i}>
                  <Choice
                    label={`${colors[i]} · ${['Conform', 'Exceed', 'Violate'][i]}`}
                    options={['Pass', 'Remark', 'Drop']}
                    value={a.mode}
                    set={(v) =>
                      change((d) => {
                        d.policer.actions[i].mode = v
                      })
                    }
                  />
                  {a.mode === 'Remark' && (
                    <Num
                      label="DSCP"
                      value={a.value}
                      set={(v) =>
                        change((d) => {
                          d.policer.actions[i].value = v
                        })
                      }
                    />
                  )}
                </div>
              ))}
            </>
          )}
          {dialog === 'Egress shaper' && (
            <>
              <div className="row">
                <b>Interface shaping</b>
                <Toggle
                  label="Enable shaping"
                  on={s.shaper.enabled}
                  set={(v) =>
                    change((d) => {
                      d.shaper.enabled = v
                    })
                  }
                />
              </div>
              <Rate b={s.shaper} set={(v) => change((d) => Object.assign(d.shaper, v))} />
              <p>
                Charges IP bytes at transmission. Packets wait for credit; a full queue can still drop
                packets.
              </p>
            </>
          )}
        </Modal>
      )}
    </>
  )
}
