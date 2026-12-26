import { useState } from 'react'
import {
  AudioLines,
  Video,
  Network,
  Database,
  Globe,
  Box,
  Plus,
  SlidersHorizontal,
  X,
  Clock3,
  Ellipsis,
  Copy,
  Trash2,
  Check,
} from 'lucide-react'
import { fixedSize, kinds, newFlow, packetFor, presets, preview, template, type Packet } from './model'
import { Choice, Modal, Num, Segments, Text, Toggle, type Editor } from './controls'
import type { Trace } from './trace'

const icons = { Voice: AudioLines, Video, BGP: Network, TCP: Database, DNS: Globe, UDP: Box, ICMP: Box }
function PacketIcon({ p }: { p: Packet }) {
  const Icon = icons[p.kind]
  return (
    <span className={`ptype ${p.kind}`}>
      <Icon />
    </span>
  )
}
function PacketEditor({ p, set, custom }: { p: Packet; set: (p: Packet) => void; custom: boolean }) {
  const patch = (changes: Partial<Packet>) => {
    const next = { ...p, ...changes }
    next.size = fixedSize(next) || next.size
    set(next)
  }
  return (
    <>
      <div className="form">
        <Text label="Display name" value={p.name} set={(name) => patch({ name })} />
        {custom && (
          <Choice
            label="Packet family"
            value={p.kind}
            options={kinds}
            set={(kind) => set({ ...template(kind), name: p.name })}
          />
        )}
        <Num label="Packets / second" value={p.pps} set={(pps) => patch({ pps })} />
        <Num label="Interval (ms)" value={1000 / p.pps} set={(v) => patch({ pps: 1000 / v })} />
        {fixedSize(p) ? (
          <label>
            IP bytes (derived)
            <input readOnly value={p.size} />
          </label>
        ) : (
          <Num label="IP bytes" value={p.size} set={(size) => patch({ size })} />
        )}
        <Num label="DSCP (0–63)" value={p.dscp} set={(dscp) => patch({ dscp })} />
        <Num label="ECN (0–3)" value={p.ecn} set={(ecn) => patch({ ecn })} />
        <Num label="TTL / hop limit" value={p.ttl} set={(ttl) => patch({ ttl })} />
        <Text label="Source IPv4 / IPv6" value={p.src} set={(src) => patch({ src })} />
        <Text label="Destination IPv4 / IPv6" value={p.dst} set={(dst) => patch({ dst })} />
        <Text label="Source MAC" value={p.srcMac} set={(srcMac) => patch({ srcMac })} />
        <Text label="DUT2 ingress MAC" value={p.dstMac} set={(dstMac) => patch({ dstMac })} />
        {p.kind !== 'ICMP' && (
          <>
            <Num label="Source port" value={p.sport} set={(sport) => patch({ sport })} />
            {!['BGP', 'DNS'].includes(p.kind) && (
              <Num label="Destination port" value={p.dport} set={(dport) => patch({ dport })} />
            )}
          </>
        )}
        {p.kind === 'TCP' && (
          <Num label="TCP flag mask (decimal)" value={p.flags} set={(flags) => patch({ flags })} />
        )}
        <Num label="VLAN (0 = untagged)" value={p.vlan} set={(vlan) => patch({ vlan })} />
        {p.vlan > 0 && <Num label="802.1p PCP" value={p.pcp} set={(pcp) => patch({ pcp })} />}
      </div>
      <p className="hint">
        {
          {
            Voice:
              'PCMU · 160 samples at 8 kHz. Changing the send rate changes replay pacing, not audio encoding.',
            Video: 'Raw RTP · 160 × 120 · 30 packets per frame. Default: 25 fps.',
            BGP: '19-byte KEEPALIVE on an assumed established TCP session to port 179. Maximum 1 packet/s.',
            DNS: 'A query for example.com on UDP port 53. No external DNS request.',
            TCP: 'Open-loop TCP segments. No acknowledgments or congestion feedback are simulated.',
            UDP: 'UDP datagram. IP size includes IP and UDP headers.',
            ICMP: 'Echo request. IPv6 uses ICMPv6 type 128.',
          }[p.kind]
        }
      </p>
    </>
  )
}
type Panel = { type: 'flow' | 'custom' | 'member' | 'add'; i: number }
export function Traffic({ s, edit, trace }: Editor & { trace: Trace | null }) {
  const [focus, focusOn] = useState(0)
  const [panel, open] = useState<Panel | null>(null)
  const [editingPasses, setEditingPasses] = useState(false)
  const repeating = editingPasses || (s.passes !== 0 && s.passes !== 1)
  const f = Math.min(focus, s.flows.length - 1),
    active = s.flows[f]
  const library = [...presets, ...s.custom]
  const load = preview(s),
    i = panel?.i ?? 0
  function add(ref: number, target: number) {
    edit((d) => {
      d.flows[target].members.push({ ref, override: null })
    })
    focusOn(target)
    open(null)
  }
  function create(p = template('UDP')) {
    open({ type: 'custom', i: s.custom.length })
    edit((d) => d.custom.push({ ...p, name: `Custom ${s.custom.length + 1}` }))
  }
  return (
    <>
      <div className="row">
        <h3>Packet library</h3>
        <span className="muted">{s.custom.length}/5 custom</span>
      </div>
      <div className="library">
        {library.map((p, j) => (
          <button key={j} onClick={() => open({ type: 'add', i: j })}>
            <PacketIcon p={p} />
            {p.name}
          </button>
        ))}
        <button className="add" disabled={s.custom.length === 5} onClick={() => create()}>
          <Plus />
          Custom
        </button>
      </div>
      <hr />
      <div className="row">
        <h3>
          Traffic flows <small>{s.flows.length}/3</small>
        </h3>
        <button
          className="link"
          disabled={s.flows.length === 3}
          onClick={() => {
            edit((d) => d.flows.push(newFlow(s.flows.length)))
            focusOn(s.flows.length)
          }}
        >
          <Plus /> Add flow
        </button>
      </div>
      <Segments
        options={['Playlist', 'Simultaneous']}
        value={s.mode}
        set={(v) =>
          edit((d) => {
            d.mode = v
          })
        }
      />
      {s.flows.map((flow, j) => {
        const playing = trace?.state.flowsOn.get(j)
        const live = trace && playing && trace.now < playing.until!
        return (
          <div className={`flow c${j} ${live ? 'live' : ''}`} key={j}>
            <div className="row">
              <b>
                <i />
                {flow.name}
              </b>
              <button
                className="plain"
                aria-label={`Edit ${flow.name}`}
                onClick={() => {
                  focusOn(j)
                  open({ type: 'flow', i: j })
                }}
              >
                <Clock3 />
                {flow.enabled ? `${flow.duration}s` : 'Muted'} <Ellipsis />
              </button>
            </div>
            {flow.members.map((m, k) => {
              const p = packetFor(s, m)
              return (
                <div className="row member" key={k}>
                  <button
                    className="plain"
                    onClick={() => {
                      focusOn(j)
                      open({ type: 'member', i: k })
                    }}
                  >
                    <PacketIcon p={p} />
                    <span>
                      {p.name}
                      <small>
                        {+p.pps.toFixed(3)} pps · {p.size} B
                      </small>
                    </span>
                  </button>
                  <button
                    className="icon"
                    aria-label={`Remove ${p.name}`}
                    onClick={() => edit((d) => d.flows[j].members.splice(k, 1))}
                  >
                    <X />
                  </button>
                </div>
              )
            })}
            <button
              className="plain muted"
              disabled={flow.members.length >= 10}
              onClick={() => {
                focusOn(j)
                open({ type: 'flow', i: j })
              }}
            >
              <Plus /> Add packet
            </button>
            {live && (
              <small>
                Pass {playing.pass! + 1} · {((playing.until! - trace.now) / 1e9).toFixed(2)}s left
              </small>
            )}
          </div>
        )
      })}
      <div className="row">
        <label className="inline">
          Playback
          <select
            value={repeating ? 'Repeat' : s.passes === 0 ? 'Loop' : 'Once'}
            onChange={(e) =>
              edit((d) => {
                d.passes = { Loop: 0, Once: 1, Repeat: 2 }[e.target.value]!
              })
            }
          >
            <option>Once</option>
            <option>Repeat</option>
            <option>Loop</option>
          </select>
        </label>
        {repeating && (
          <label>
            Total passes
            <input
              type="number"
              min={1}
              max={1000}
              step={1}
              value={Number.isFinite(s.passes) ? s.passes : ''}
              onFocus={() => setEditingPasses(true)}
              onBlur={() => setEditingPasses(false)}
              onChange={(event) => {
                const count = event.target.valueAsNumber
                edit((d) => {
                  d.passes = count === 0 ? NaN : count
                })
              }}
            />
          </label>
        )}
      </div>
      <div className="note">
        <div className="row">
          <b>Peak offered load</b>
          <strong>{+load.mbps.toFixed(3)} Mbps</strong>
        </div>
        <div className="track">
          <div style={{ width: `${Math.min(100, (100 * load.wire) / Math.min(s.input, s.output))}%` }} />
        </div>
        {+load.wire.toFixed(3)} Mbps on wire · {load.count.toLocaleString()} pkts/pass
        {load.wire > Math.min(s.input, s.output) && (
          <small>{s.input < s.output ? 'Ingress' : 'Egress'} capacity exceeded</small>
        )}
      </div>
      {panel && (
        <Modal
          title={
            panel.type === 'flow'
              ? active.name
              : panel.type === 'member'
                ? 'Packet in ' + active.name
                : panel.type === 'custom'
                  ? 'Custom template'
                  : library[i].name
          }
          close={() => open(null)}
        >
          {panel.type === 'add' && (
            <>
              <p className="hint">
                {library[i].size} IP bytes · {+library[i].pps.toFixed(3)} pps · DSCP {library[i].dscp}
              </p>
              {s.flows.map((flow, j) => (
                <button
                  key={j}
                  className="full"
                  disabled={flow.members.length >= 10}
                  onClick={() => add(i, j)}
                >
                  <Plus /> Add to {flow.name}
                </button>
              ))}
              {i >= 5 ? (
                <button onClick={() => open({ type: 'custom', i: i - 5 })}>
                  <SlidersHorizontal />
                  Edit shared template
                </button>
              ) : (
                <button disabled={s.custom.length === 5} onClick={() => create(library[i])}>
                  <Copy />
                  Clone as custom
                </button>
              )}
            </>
          )}
          {panel.type === 'custom' && (
            <>
              <p>
                Changes affect linked flows without individual overrides. Choose a flow below to add this
                template.
              </p>
              <PacketEditor
                p={s.custom[i]}
                custom
                set={(p) =>
                  edit((d) => {
                    d.custom[i] = p
                  })
                }
              />
              {s.flows.map((flow, j) => (
                <button
                  key={j}
                  className="full"
                  disabled={flow.members.length >= 10}
                  onClick={() => add(i + 5, j)}
                >
                  <Plus />
                  Add to {flow.name}
                </button>
              ))}
              {s.flows.some((flow) => flow.members.some((m) => m.ref === i + 5)) ? (
                <p>Detach from all flows before deleting.</p>
              ) : (
                <button
                  onClick={() => {
                    edit((d) => {
                      d.custom.splice(i, 1)
                      d.flows.forEach((flow) =>
                        flow.members.forEach((m) => {
                          if (m.ref > i + 5) m.ref--
                        }),
                      )
                    })
                    open(null)
                  }}
                >
                  <Trash2 />
                  Delete template
                </button>
              )}
            </>
          )}
          {panel.type === 'member' && (
            <>
              <PacketEditor
                p={packetFor(s, active.members[i])}
                custom={false}
                set={(p) =>
                  edit((d) => {
                    d.flows[f].members[i].override = p
                  })
                }
              />
              <button
                onClick={() =>
                  edit((d) => {
                    d.flows[f].members[i].override = null
                  })
                }
              >
                Reset to template
              </button>
            </>
          )}
          {panel.type === 'flow' && (
            <>
              <div className="row">
                <b>Generate traffic</b>
                <Toggle
                  label="Generate traffic"
                  on={active.enabled}
                  set={(v) =>
                    edit((d) => {
                      d.flows[f].enabled = v
                    })
                  }
                />
              </div>
              <div className="form">
                <Text
                  label="Flow name"
                  value={active.name}
                  set={(v) =>
                    edit((d) => {
                      d.flows[f].name = v
                    })
                  }
                />
                <Num
                  label="Duration (seconds)"
                  value={active.duration}
                  set={(v) =>
                    edit((d) => {
                      d.flows[f].duration = v
                    })
                  }
                />
                {s.mode === 'Simultaneous' && (
                  <Num
                    label="Start offset (seconds)"
                    value={active.start}
                    set={(v) =>
                      edit((d) => {
                        d.flows[f].start = v
                      })
                    }
                  />
                )}
              </div>
              <h3>Add a packet type</h3>
              <div className="library">
                {library.map((p, j) => (
                  <button key={j} disabled={active.members.length >= 10} onClick={() => add(j, f)}>
                    <PacketIcon p={p} />
                    {p.name}
                  </button>
                ))}
              </div>
              <div className="actions">
                <button
                  onClick={() =>
                    edit((d) =>
                      d.flows.forEach((flow, j) => {
                        flow.enabled = j === f
                      }),
                    )
                  }
                >
                  <Check />
                  Solo
                </button>
                <button
                  disabled={s.flows.length >= 3}
                  onClick={() => {
                    edit((d) =>
                      d.flows.push({ ...structuredClone(active), name: `Flow ${s.flows.length + 1}` }),
                    )
                    open(null)
                  }}
                >
                  <Copy />
                  Duplicate
                </button>
                <button
                  disabled={s.flows.length === 1}
                  onClick={() => {
                    edit((d) => d.flows.splice(f, 1))
                    open(null)
                  }}
                >
                  <Trash2 />
                  Delete
                </button>
              </div>
            </>
          )}
        </Modal>
      )}
    </>
  )
}
