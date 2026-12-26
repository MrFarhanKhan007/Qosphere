import { useState } from 'react'
import {
  Activity,
  ArrowDownToLine,
  CircleSlash,
  Clock,
  Maximize2,
  Minus,
  Plus,
  Settings2,
} from 'lucide-react'
import { preview, type Scenario } from './model'
import { decisionMs, type Playback } from './usePlayback'

function Device({ i }: { i: number }) {
  const tint = ['#0aafaa', '#3778fb', '#8759e5'][i]
  return (
    <svg className="device" viewBox="0 0 132 118" aria-hidden>
      <defs>
        <linearGradient id={`body${i}`} x2="0.8" y2="1">
          <stop stopColor={tint} />
          <stop offset="1" stopColor={['#05777b', '#1746bf', '#5834b4'][i]} />
        </linearGradient>
        <linearGradient id={`lid${i}`} x2="0.6" y2="1">
          <stop stopColor={['#5fe4cd', '#80b5ff', '#c4a2ff'][i]} />
          <stop offset="1" stopColor={tint} />
        </linearGradient>
      </defs>
      <ellipse cx="66" cy="100" rx="51" ry="10" fill={tint} opacity=".1" />
      {i === 0 ? (
        <g>
          <path d="M54 78h24l3 14 13 5v4H38v-4l13-5Z" fill={`url(#body${i})`} />
          <rect x="12" y="16" width="108" height="69" rx="10" fill={`url(#body${i})`} />
          <rect x="12" y="13" width="108" height="68" rx="10" fill={`url(#lid${i})`} />
          <rect x="18" y="19" width="96" height="53" rx="6" fill="#0c4459" />
          {[0, 1, 2, 3].map((n) => (
            <path key={n} d={`M21 ${27 + n * 12}h90`} stroke="#8aeee2" opacity=".12" />
          ))}
          <path
            d="M26 49h14l7-13 9 23 10-34 9 24h10l6-9 6 9h9"
            fill="none"
            stroke="#74ffe1"
            strokeWidth="3.6"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <circle cx="66" cy="76" r="2" fill="white" />
        </g>
      ) : i === 1 ? (
        <g>
          <path d="M6 41v32a60 27 0 0 0 120 0V41Z" fill={`url(#body${i})`} />
          <path d="M7 63a59 26 0 0 0 118 0" fill="none" stroke="#b8deff" opacity=".45" strokeWidth="2" />
          <ellipse
            cx="66"
            cy="41"
            rx="60"
            ry="27"
            fill={`url(#lid${i})`}
            stroke="#9dcbff"
            strokeWidth="1.5"
          />
          <g fill="white" transform="translate(66 41) scale(1 .48) rotate(45)">
            <path d="M-6 -7v-22h-12L0 -48l18 19H6v22ZM-6 7v22h-12L0 48l18-19H6V7Z" />
            <path d="M7 0l18-17v11h23V6H25v11ZM-7 0l-18-17v11h-23V6h23v11Z" />
          </g>
          {[0, 1, 2, 3].map((n) => (
            <rect
              key={n}
              x={50 + n * 10}
              y="76"
              width="6"
              height="5"
              rx="1.5"
              fill={n === 0 ? '#64f4dc' : '#d1edff'}
            />
          ))}
        </g>
      ) : (
        <g>
          {[2, 1, 0].map((n) => (
            <g key={n} transform={`translate(0 ${n * 25})`}>
              <path d="M22 27l15-14h58l15 14Z" fill={`url(#lid${i})`} />
              <rect x="21" y="24" rx="6" width="90" height="25" fill={`url(#body${i})`} />
              <path d="M34 36h25" stroke="#30237c" strokeWidth="6" strokeLinecap="round" />
              <circle cx="89" cy="36" r="3" fill="#bbffe6" />
              <circle cx="99" cy="36" r="3" fill="#ddd4ff" />
            </g>
          ))}
        </g>
      )}
    </svg>
  )
}
function Link({ i, s, pb, settings }: { i: number; s: Scenario; pb: Playback; settings: () => void }) {
  const { trace: t } = pb
  const active = [...(t?.state.active.values() ?? [])]
    .map((j) => t!.events[j])
    .filter(
      (e) => e.stage === (i ? 'Transmit' : 'Ingress') && (pb.speed !== 'guided' || e.id === pb.packetId),
    )
  const groups =
    active.length > 8
      ? [
          active.filter((e) => e.id === pb.selected),
          ...s.flows.map((_, f) =>
            active.filter((e) => e.id !== pb.selected && t!.paths[e.id].source.flow === f),
          ),
        ]
      : active.map((e) => [e])
  return (
    <div className="cable">
      <button className="linkrate" onClick={settings}>
        {i ? s.output : s.input} Mbps
      </button>
      <div className="line">
        <i />
        <i />
      </div>
      {groups.map((group) => {
        const e = group.find((g) => g.id === pb.selected) ?? group[0]
        if (!e || !t) return null
        const flow = t.paths[e.id].source.flow
        return (
          <button
            key={e.id}
            className={`flying c${flow} ${e.id === pb.selected ? 'pinned' : ''} ${pb.speed === 'guided' ? 'guided-packet' : ''}`}
            style={{ left: `${(100 * (t.now - e.t)) / (e.end! - e.t)}%` }}
            onClick={() => {
              pb.select(e.id)
              pb.play(false)
            }}
            title={group.map((g) => `#${g.id}`).join(', ')}
          >
            {pb.speed === 'guided' ? `#${e.id}` : group.length > 1 ? group.length : ''}
          </button>
        )
      })}
      <span>{i ? 'Egress' : 'Ingress'}</span>
    </div>
  )
}
export function Topology({
  draft,
  pb,
  settings,
  inspect,
}: {
  draft: Scenario
  pb: Playback
  settings: () => void
  inspect: (tab: 'Queues' | 'Statistics' | 'Events') => void
}) {
  const [zoom, setZoom] = useState(1)
  const t = pb.trace,
    s = t?.s ?? draft,
    g = t?.state.total
  const load = preview(s)
  const packet = pb.speed === 'guided' ? t?.journey(pb.packetId).at(-1) : undefined
  const source = packet && t?.paths[packet.id].source
  const station =
    !packet || packet.end ? -1 : packet.stage === 'Generate' ? 0 : packet.stage === 'Receive' ? 2 : 1
  const starting = pb.playing && !t?.events.length
  const stats = [
    {
      icon: Activity,
      label: 'Throughput',
      value: t?.now ? +((g!.bytes * 8000) / t.now).toFixed(2) : 0,
      unit: 'Mbps',
    },
    { icon: Clock, label: 'Avg latency', value: g?.rx ? +(g.latency / g.rx).toFixed(2) : 0, unit: 'ms' },
    { icon: ArrowDownToLine, label: 'Delivered', value: g?.rx ?? 0, unit: 'pkts' },
    { icon: CircleSlash, label: 'Dropped', value: g?.drops ?? 0, unit: 'pkts' },
  ]
  return (
    <main className="topology">
      <div className="row tools">
        <div className="actions">
          <span className={`status ${pb.playing ? 'running' : ''}`}>
            <i />
            {starting
              ? 'Preparing packets…'
              : pb.playing
                ? 'Running'
                : t?.complete
                  ? 'Complete'
                  : t
                    ? 'Paused'
                    : 'Ready'}
          </span>
          <span className="profile">
            {pb.speed === 'guided' ? 'Guided · 2 s per decision' : 'Routed lab'}
          </span>
        </div>
        <button className="icon" aria-label="Link settings" onClick={settings}>
          <Settings2 />
        </button>
      </div>
      {packet && source && (
        <div
          className={`guide-status c${source.flow}`}
          key={`${packet.id}-${packet.stage}-${packet.label}-${packet.t}`}
        >
          <b>
            #{packet.id} · {source.packet.name}
          </b>
          <span>
            {packet.stage} · {packet.label}
          </span>
          {!t?.complete && (
            <div
              style={{
                animationDuration: `${decisionMs}ms`,
                animationPlayState: pb.playing ? 'running' : 'paused',
              }}
            />
          )}
        </div>
      )}
      <div className="scene">
        <div className="network" style={{ transform: `scale(${zoom})` }}>
          {['Traffic generator', 'QoS router', 'Receiver'].map((name, i) => (
            <div key={i} className="station">
              {station === i && packet && source && (
                <span className={`device-packet c${source.flow} ${packet.stage === 'Drop' ? 'lost' : ''}`}>
                  #{packet.id} · {packet.stage === 'Receive' ? 'Delivered' : packet.stage}
                </span>
              )}
              <button
                className="node"
                onClick={() => inspect(i === 0 ? 'Events' : i === 1 ? 'Queues' : 'Statistics')}
              >
                <Device i={i} />
                <b>DUT{i + 1}</b>
                <span>{name}</span>
              </button>
              {i !== 2 && <Link i={i} s={s} pb={pb} settings={settings} />}
            </div>
          ))}
        </div>
      </div>
      <div className="row legend">
        <div className="actions">
          {s.flows.map(
            (f, i) =>
              f.enabled && (
                <span key={i} className={`c${i}`}>
                  <i />
                  {f.name}
                </span>
              ),
          )}
        </div>
        <div className="zoom">
          <button aria-label="Zoom out" disabled={zoom <= 0.76} onClick={() => setZoom((z) => z - 0.1)}>
            <Minus />
          </button>
          <button aria-label="Reset zoom" onClick={() => setZoom(1)}>
            {Math.round(zoom * 100)}%
          </button>
          <button aria-label="Zoom in" disabled={zoom >= 1.19} onClick={() => setZoom((z) => z + 0.1)}>
            <Plus />
          </button>
          <button aria-label="Fit topology" onClick={() => setZoom(1)}>
            <Maximize2 />
          </button>
        </div>
      </div>
      <div className="summary" title={`Peak offered: ${load.mbps.toFixed(3)} Mbps IP`}>
        {stats.map(({ icon: Icon, label, value, unit }, i) => (
          <button key={label} onClick={() => inspect(i === 3 ? 'Events' : 'Statistics')}>
            <span>
              <Icon />
              {label}
            </span>
            <b>
              {value.toLocaleString()} <small>{unit}</small>
            </b>
          </button>
        ))}
      </div>
    </main>
  )
}
