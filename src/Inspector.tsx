import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  ChevronsRight,
  CornerDownLeft,
  Gauge,
  Layers,
  ListFilter,
  Network,
  ScanLine,
  Send,
  Timer,
  X,
} from 'lucide-react'
import { ds, protocol, queue, type Scenario } from './model'
import { encode } from './packets'
import { type Stage } from './engine'
import { type Trace, type Counters } from './trace'
import { Modal } from './controls'
import type { Playback } from './usePlayback'

const pipeline: { label: string; icon: typeof Gauge; stages: Stage[] }[] = [
  { label: 'Ingress', icon: CornerDownLeft, stages: ['Generate', 'Ingress'] },
  { label: 'Classify', icon: ListFilter, stages: ['Classify'] },
  { label: 'Police', icon: Gauge, stages: ['Police'] },
  { label: 'Mark', icon: ScanLine, stages: ['Mark'] },
  { label: 'Forward', icon: Network, stages: ['Route'] },
  { label: 'Queue', icon: Layers, stages: ['Queue'] },
  { label: 'Shape', icon: Timer, stages: ['Shape'] },
  { label: 'Schedule', icon: ChevronsRight, stages: ['Schedule'] },
  { label: 'Egress', icon: Send, stages: ['Transmit', 'Receive'] },
]
function PacketDetail({ id, t, close }: { id: number; t: Trace; close: () => void }) {
  const path = t.paths[id],
    src = path.source,
    p = src.packet
  const journey = t.journey(id),
    header = journey.filter((e) => e.header).at(-1)?.header ?? p
  const hex = Array.from(encode(header, src.n, src.flow * 10 + src.member + 1), (v) =>
    v.toString(16).padStart(2, '0'),
  ).join(' ')
  return (
    <Modal title={`Packet #${id} · ${p.name}`} close={close}>
      <p>
        {t.s.flows[src.flow].name} · pass {src.pass + 1} · stream {src.member + 1} · packet {src.n + 1}
      </p>
      <div className="note">
        <b>
          {protocol(p)} · {p.size} IP bytes
        </b>
        <small>
          {p.src} → {p.dst}
        </small>
        <small>
          DSCP {ds(p.dscp)} → {ds(header.dscp)} · ECN {p.ecn} → {header.ecn}
        </small>
        <small>
          TTL {p.ttl} → {header.ttl} · {p.vlan ? `VLAN ${p.vlan} · PCP ${p.pcp} → ${header.pcp}` : 'Untagged'}
        </small>
      </div>
      {journey.map((e, i) => (
        <div className="history" key={i}>
          <b>
            {(e.t / 1e6).toFixed(4)} ms · {e.stage} · {e.label}
          </b>
          <p>{e.reason}</p>
        </div>
      ))}
      <details>
        <summary>Current frame bytes (without padding / FCS)</summary>
        <code>{hex}</code>
      </details>
    </Modal>
  )
}
function Pipeline({ s, pb, id, details }: { s: Scenario; pb: Playback; id: number; details: () => void }) {
  const t = pb.trace,
    journey = t?.journey(id) ?? [],
    last = journey.at(-1)
  const [focus, setFocus] = useState<number | null>(null)
  const pipelineRef = useRef<HTMLDivElement>(null)
  const dropped = last?.stage === 'Drop'
  const active = dropped
    ? last.q !== undefined
      ? 5
      : last.label === 'Policer'
        ? 2
        : 4
    : pipeline.findIndex((x) => last && x.stages.includes(last.stage))
  useEffect(() => {
    if (pb.playing) setFocus(null)
    if (pb.speed !== 'guided' || active < 0) return
    const row = pipelineRef.current
    const panel = row?.parentElement
    if (!row || !panel || panel.scrollWidth <= panel.clientWidth) return
    const card = row.children[active].getBoundingClientRect()
    panel.scrollLeft +=
      card.left + card.width / 2 - panel.getBoundingClientRect().left - panel.clientWidth / 2
  }, [active, pb.speed, pb.playing])
  const idle = [
    'in0',
    s.qos ? `${s.classes.length} classes` : 'Bypass',
    s.qos && s.policer.enabled ? s.policer.type : 'Off',
    s.qos ? 'Class actions' : 'Bypass',
    'Static route',
    s.qos ? `${s.queues.length} queues` : 'FIFO',
    s.qos && (s.shaper.enabled || s.queues.some((q) => q.shaper.enabled)) ? 'On' : 'Off',
    s.qos ? s.scheduler : 'FIFO',
    'out0',
  ]
  const decisions = pipeline.map((x, i) =>
    dropped && i === active ? last : journey.filter((e) => x.stages.includes(e.stage)).at(-1),
  )
  const detail = focus === null ? last : decisions[focus]
  return (
    <>
      <div className="pipeline" ref={pipelineRef}>
        {pipeline.map(({ icon: Icon, label }, i) => {
          const e = decisions[i]
          return (
            <div key={label}>
              <button
                className={`${active === i ? 'current' : ''} ${focus === i ? 'focused' : ''} ${e?.stage === 'Drop' ? 'drop' : ''}`}
                onClick={() => {
                  pb.play(false)
                  setFocus(focus === i ? null : i)
                }}
              >
                <Icon />
                <b>{label}</b>
                <small>{e?.label ?? (dropped && i > active ? 'Skipped' : idle[i])}</small>
              </button>
              {i < 8 && <ArrowRight />}
            </div>
          )
        })}
      </div>
      <div className={`row explanation ${pb.speed === 'guided' ? 'guided' : ''}`}>
        {last ? (
          <>
            <button className="link" onClick={details}>
              #{id} · {t!.paths[id].source.packet.name}
            </button>
            <span>
              {detail ? `${detail.stage}: ${detail.reason}` : 'No decision recorded at this stage.'}
            </span>
          </>
        ) : (
          <span>
            {focus === null
              ? pb.speed === 'guided'
                ? 'Run follows one packet at a time. Switch to 1× or faster to finish the full experiment.'
                : 'Run the lab or use Step to pin packet #1. Choose Next for #1 to follow its decisions.'
              : `${pipeline[focus].label} · ${idle[focus]}`}
          </span>
        )}
        {focus !== null && (
          <button className="icon" onClick={() => setFocus(null)} aria-label="Follow latest stage">
            <X />
          </button>
        )}
      </div>
    </>
  )
}
function Queues({ s, pb, pick }: { s: Scenario; pb: Playback; pick: (i: number) => void }) {
  const t = pb.trace
  const [offset, move] = useState<Record<number, number>>({})
  return (
    <div className="queuegrid">
      {(s.qos ? s.queues : [queue(0)]).map((q, i) => {
        const live = t?.state.queues[i],
          size = live?.ids.size ?? 0,
          bytes = live?.bytes ?? 0
        const util = ((q.unit === 'packets' ? size : bytes) / q.limit) * 100
        const age = live?.ids.size
          ? (t!.now - t!.journey(live.ids.values().next().value!).find((e) => e.stage === 'Queue')!.t) / 1e6
          : 0
        const start = Math.min(offset[i] ?? 0, Math.max(0, Math.floor((size - 1) / 64) * 64))
        return (
          <div key={i} className="qcard">
            <div className="row">
              <b>
                Q{i} · {q.name}
              </b>
              <em>{q.aqm}</em>
            </div>
            <div className="track">
              <div style={{ width: `${util}%` }} />
            </div>
            {size} pkts · {bytes} B · {util.toFixed(1)}% · {live?.drops ?? 0} drops
            <small>
              Peak {live?.peak ?? 0} · head {age.toFixed(2)} ms · mean{' '}
              {live && t?.now ? ((live.area + (t.now - live.last) * size) / t.now).toFixed(2) : 0} pkts
            </small>
            {q.aqm !== 'Tail drop' && (
              <small>
                EWMA {live?.avg.toFixed(2) ?? 0} · {q.curves[0].min}–{q.curves[0].max} {q.unit}
              </small>
            )}
            {size > 64 && (
              <div className="row">
                <button disabled={!start} onClick={() => move({ ...offset, [i]: start - 64 })}>
                  Previous
                </button>
                {start + 1}–{Math.min(start + 64, size)}
                <button
                  disabled={start + 64 >= size}
                  onClick={() => {
                    pb.play(false)
                    move({ ...offset, [i]: start + 64 })
                  }}
                >
                  Next
                </button>
              </div>
            )}
            <div className="chips">
              {Array.from(live?.ids ?? [])
                .slice(start, start + 64)
                .map((n) => (
                  <button key={n} className={`c${t!.paths[n].source.flow}`} onClick={() => pick(n)}>
                    <i />#{n}
                  </button>
                ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}
function Events({ pb, pick }: { pb: Playback; pick: (i: number) => void }) {
  const [filter, set] = useState(''),
    [page, to] = useState(0)
  const t = pb.trace
  if (!t) return <p>Run a simulation to record decisions.</p>
  const list: number[] = []
  const query = filter.trim().toLowerCase()
  for (let i = t.cursor - 1; i >= 0 && list.length < (page + 1) * 40 + 1; i--) {
    const e = t.events[i]
    if (
      !query ||
      (query.startsWith('#')
        ? e.id === Number(query.slice(1))
        : `${e.label} ${e.stage} ${e.reason}`.toLowerCase().includes(query))
    )
      list.push(i)
  }
  return (
    <>
      <div className="actions">
        <input
          aria-label="Filter events"
          placeholder="Filter by #ID, stage, class or reason"
          value={filter}
          onChange={(e) => {
            set(e.target.value)
            to(0)
          }}
        />
        <button disabled={!page} onClick={() => to(page - 1)}>
          Newer
        </button>
        <button
          disabled={list.length <= (page + 1) * 40}
          onClick={() => {
            pb.play(false)
            to(page + 1)
          }}
        >
          Older
        </button>
        {['Drop', 'Shape'].map((stage) => {
          const j = t.events.findIndex(
            (e) => e.stage === stage && (stage !== 'Shape' || e.until !== undefined),
          )
          return (
            <button
              key={stage}
              disabled={j < 0}
              onClick={() => {
                pb.seek(j + 1)
                pb.select(t.events[j].id)
                to(0)
                set('')
              }}
            >
              First {stage === 'Drop' ? 'drop' : 'shaping delay'}
            </button>
          )
        })}
      </div>
      {list.slice(page * 40, page * 40 + 40).map((i) => {
        const e = t.events[i]
        return (
          <button
            key={i}
            className="event"
            onClick={() => {
              pb.seek(i + 1)
              if (e.id) pick(e.id)
            }}
          >
            <span>{(e.t / 1e6).toFixed(4)} ms</span>
            <b>{e.id ? `#${e.id}` : '—'}</b>
            <strong>{e.stage}</strong>
            <span>
              {e.label} · {e.reason}
            </span>
          </button>
        )
      })}
    </>
  )
}
function Metrics({ t, name }: { t: Trace; name: string }) {
  const st = t.state
  function stat(label: string, g: Counters) {
    const p95 = g.rx ? [...g.delays].sort((a, b) => a - b)[Math.ceil(g.rx * 0.95) - 1] : 0
    return (
      <tr key={label}>
        <td>{label}</td>
        <td>{g.sent}</td>
        <td>{g.rx}</td>
        <td>{g.drops}</td>
        <td>{t.complete && g.sent ? ((g.drops / g.sent) * 100).toFixed(2) + '%' : '—'}</td>
        <td>{t.now ? ((g.bytes * 8000) / t.now).toFixed(3) : '—'}</td>
        <td>{g.rx ? (g.latency / g.rx).toFixed(3) : '—'}</td>
        <td>{g.rx ? p95.toFixed(3) : '—'}</td>
        <td>{g.pairs ? (g.jitter / g.pairs).toFixed(3) : '—'}</td>
        <td>{g.ce}</td>
      </tr>
    )
  }
  return (
    <div>
      <h3>
        {name} · {t.s.qos ? t.s.scheduler : 'FIFO baseline'} · {t.seconds.toFixed(3)} s{' '}
        {st.drain ? `(drain ${((t.now - st.drain) / 1e9).toFixed(3)} s)` : ''}
      </h3>
      <table>
        <thead>
          <tr>
            {[
              'Traffic',
              'Sent',
              'Received',
              'Drops',
              'Loss',
              'Mbps',
              'Mean ms',
              'p95 ms',
              'Jitter ms',
              'CE',
            ].map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {stat('Total', st.total)}
          {st.flows.map((g, i) => stat(`${i + 1}. ${t.s.flows[i].name}`, g))}
          {st.streams.flatMap((streams, i) => streams.map((g, j) => stat(`Stream ${i + 1}.${j + 1}`, g)))}
          {t.s.qos && st.classes.map((g, i) => stat(`Class ${i + 1}: ${t.s.classes[i].name}`, g))}
          {st.queues.map((g, i) => stat(`Queue ${i}`, g.stats))}
        </tbody>
      </table>
      <p>
        {[...st.reasons].map(([r, n]) => `${r}: ${n}`).join(' · ') || 'No drops'} · Jitter: mean absolute
        change in consecutive delays per stream. Loss shown after drain.
      </p>
    </div>
  )
}
export const tabs = ['Pipeline', 'Events', 'Queues', 'Statistics', 'Compare'] as const
export type Tab = (typeof tabs)[number]
export function Inspector({ draft, pb, tab }: { draft: Scenario; pb: Playback; tab: Tab }) {
  const [view, setView] = useState(0)
  const t = pb.trace,
    s = t?.s ?? draft
  const id = pb.selected && t?.journey(pb.selected).length ? pb.selected : (t?.state.lastId ?? 0)
  const next = t?.paths[id]?.indices.find((i) => i >= t.cursor)
  function pick(i: number) {
    pb.play(false)
    pb.select(i)
    setView(i)
  }
  const b = pb.baseline
  const inputs = (s: Scenario) =>
    JSON.stringify([s.mode, s.passes, s.custom, s.flows, s.input, s.output, s.delay])
  return (
    <>
      <div className="inspector">
        {tab === 'Pipeline' && <Pipeline s={s} pb={pb} id={id} details={() => pick(id)} />}
        {tab === 'Queues' && <Queues s={s} pb={pb} pick={pick} />}
        {tab === 'Events' && <Events pb={pb} pick={pick} />}
        {tab === 'Statistics' &&
          (t ? (
            <Metrics t={t} name="Current run" />
          ) : (
            <p>Run the lab to measure delivery, latency, jitter and loss.</p>
          ))}
        {tab === 'Compare' &&
          (!t || !b ? (
            <p>Finish a run, then choose Compare to run the other policy against the same traffic.</p>
          ) : (
            <>
              <p>
                {inputs(b.s) === inputs(t.s)
                  ? 'Same traffic schedule'
                  : 'Changed inputs — not a policy-only comparison'}{' '}
                · {t.complete ? 'Both runs drained' : 'Run B in progress'}
              </p>
              {id > 0 && inputs(b.s) === inputs(t.s) && (
                <p>
                  Packet #{id}:{' '}
                  {[b, t]
                    .map((tr) => {
                      const steps = tr.journey(id),
                        tx = steps.find((e) => e.stage === 'Schedule'),
                        arrival = steps.find((e) => e.stage === 'Queue')
                      return `${steps.at(-1)?.label} · ${tx && arrival ? ((tx.t - arrival.t) / 1e6).toFixed(3) + ' ms queued' : 'no departure'} · ${steps.find((e) => e.stage === 'Transmit')?.label ?? '—'}`
                    })
                    .join(' → ')}
                </p>
              )}
              <Metrics t={b} name="A" />
              <Metrics t={t} name="B" />
            </>
          ))}
      </div>
      <div className="scrub">
        <button className="plain" disabled={!t?.cursor} onClick={() => pb.seek((t?.cursor ?? 1) - 1)}>
          Prev
        </button>
        <input
          type="range"
          aria-label="Timeline"
          min={0}
          max={t?.events.length || 1}
          value={t?.cursor || 0}
          onChange={(e) => pb.seek(+e.target.value)}
        />
        <span>{(t?.cursor ?? 0).toLocaleString()} events</span>
        <button
          className="plain"
          disabled={next === undefined}
          onClick={() => {
            if (next !== undefined) {
              pb.select(id)
              pb.seek(next + 1)
            }
          }}
        >
          Next for #{id || '—'}
        </button>
        {!!pb.selected && !(pb.speed === 'guided' && pb.playing) && (
          <button className="link" onClick={() => pb.select(0)}>
            Unpin
          </button>
        )}
      </div>
      {view > 0 && t && <PacketDetail id={view} t={t} close={() => setView(0)} />}
    </>
  )
}
