import { useEffect, useState, type CSSProperties, type PointerEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { Analytics } from '@vercel/analytics/react'
import { SpeedInsights } from '@vercel/speed-insights/react'
import {
  exportScenario,
  importScenario,
  initialTheme,
  loadScenario,
  rememberTheme,
  saveScenario,
} from './browserStorage'
import {
  Activity,
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  FolderOpen,
  Moon,
  PanelLeft,
  PanelRight,
  Pause,
  Play,
  RotateCcw,
  Settings2,
  StepForward,
  Sun,
  X,
  Square,
} from 'lucide-react'
import { blank, type Scenario } from './model'
import { labs, experiment } from './labs'
import { Modal, Num, Segments, type Editor } from './controls'
import { Traffic } from './Traffic'
import { Policy } from './Policy'
import { Topology } from './Topology'
import { Inspector, tabs, type Tab } from './Inspector'
import { usePlayback } from './usePlayback'
import { QosBot, TourWelcome, useTour } from './QosBot'
import { HelpMenu, ResourcePage, useResourcePage } from './Resources'
import '@fontsource-variable/inter'
import './style.css'
import './learning.css'

function stripUrlExtras<T extends { url: string }>(event: T) {
  return { ...event, url: event.url.split(/[?#]/, 1)[0] }
}

function App() {
  const [practice, setPractice] = useState(false)
  const page = useResourcePage()
  // Hash navigation doesn't change the pathname. Report only recognized learning pages.
  const path = page ? `/${page.hash.slice(1)}` : '/'
  return (
    <>
      <div hidden={practice}>
        <Lab practice={false} switchLab={setPractice} page={page} />
      </div>
      {practice && <Lab practice switchLab={setPractice} />}
      {import.meta.env.PROD && location.protocol === 'https:' && (
        <>
          <Analytics route={path} path={path} beforeSend={stripUrlExtras} />
          <SpeedInsights beforeSend={stripUrlExtras} />
        </>
      )}
    </>
  )
}

function Lab({
  practice,
  switchLab,
  page,
}: {
  practice: boolean
  switchLab: (practice: boolean) => void
  page?: ReturnType<typeof useResourcePage>
}) {
  const pb = usePlayback()
  const tour = useTour(practice, pb.canStepPacket)
  const [s, update] = useState(() => experiment(0))
  const [lab, choose] = useState(0)
  const [dark, theme] = useState(initialTheme)
  const [left, L] = useState(innerWidth > 970),
    [right, R] = useState(innerWidth > 970),
    [bottom, B] = useState(innerHeight >= 595)
  const [tab, setTab] = useState<Tab>('Pipeline')
  const [modal, open] = useState('')
  const [message, notify] = useState('')
  const [sizes, resize] = useState<Record<string, string>>({})
  const t = pb.trace
  useEffect(() => {
    if (page) pb.play(false)
  }, [page, pb.play])
  function finishTour() {
    tour.end()
    if (practice) switchLab(false)
  }
  const dirty = !!t && JSON.stringify(t.s) !== JSON.stringify(s)
  const prepared = lab >= 0 && JSON.stringify(s) === JSON.stringify(experiment(lab))
  const editor: Editor = {
    s,
    edit: (fn) => {
      const next = structuredClone(s)
      fn(next)
      update(next)
      pb.setError('')
    },
  }
  const inspect = (v: Tab) => {
    setTab(v)
    B(true)
  }
  function load(config: Scenario, i = -1) {
    update(config)
    choose(i)
    pb.reset()
    setTab('Pipeline')
    open('')
    notify('')
  }
  function report(e: unknown) {
    notify(e instanceof Error ? e.message : String(e))
  }
  function panel(side: string) {
    const mobile = innerWidth <= 970
    if (side === 'left') {
      L(!left)
      if (mobile) R(false)
    } else {
      R(!right)
      if (mobile) L(false)
    }
  }
  function drag(e: PointerEvent, side: string) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const width = side === 'left' ? e.clientX : innerWidth - e.clientX
    const px =
      side === 'bottom'
        ? Math.min(innerHeight * 0.65, Math.max(180, innerHeight - e.clientY))
        : Math.min(innerWidth * 0.34, Math.max(255, width))
    resize({ ...sizes, [`--${side}`]: `${px}px` })
  }
  const grip = (side: string) => (
    <div
      className={`grip ${side}`}
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={(e) => drag(e, side)}
    />
  )
  function compare() {
    const next = dirty || lab < 0 ? s : experiment(lab, true)
    update(next)
    pb.run(next, { compare: true })
    inspect('Compare')
  }
  if (page && !practice) return <ResourcePage page={page} dark={dark} />
  const target = tour.lesson?.target
  const tourPanel = target?.startsWith('.leftpanel')
    ? 'traffic'
    : target?.startsWith('.rightpanel')
      ? 'policy'
      : 'canvas'
  return (
    <div
      className={`app ${dark ? 'dark' : ''}`}
      style={sizes as CSSProperties}
      data-tour={tour.lesson ? tourPanel : undefined}
      onClick={tour.lesson?.task ? tour.onTask : undefined}
    >
      <header className="topbar">
        <div className="brand">
          <svg width="33" height="33" viewBox="0 0 36 36" aria-hidden>
            <rect width="36" height="36" rx="10" fill="#2465f5" />
            <path
              d="M8 12l10-5 10 5-10 5zM8 18l10 5 10-5M8 24l10 5 10-5"
              fill="none"
              stroke="white"
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </svg>
          Qo<span>sphere</span>
        </div>
        <select
          className="labs"
          aria-label="Experiment"
          value={lab}
          onChange={(e) => {
            const i = +e.target.value
            load(i < 0 ? blank() : experiment(i), i)
          }}
        >
          {labs.map((name, i) => (
            <option key={name} value={i}>
              {name}
            </option>
          ))}
          <option value={-1}>New playlist</option>
        </select>
        <div className="transport">
          <button
            className="icon"
            onClick={() => pb.reset()}
            title="Reset playback"
            aria-label="Reset playback"
          >
            <RotateCcw />
          </button>
          <button
            className="primary"
            disabled={t?.limited && t.cursor === t.events.length}
            onClick={() => {
              if (!pb.playing && pb.speed === 'guided') inspect('Pipeline')
              pb.toggle(s)
            }}
          >
            {pb.playing ? <Pause /> : <Play />}
            {pb.playing ? 'Pause' : t?.complete ? 'Replay' : t ? 'Resume' : 'Run'}
          </button>
          <button
            className="icon"
            title="Step one decision"
            aria-label="Step"
            disabled={t?.complete || (t !== null && !t.events.length)}
            onClick={() => {
              if (t) {
                pb.select(0)
                pb.seek(t.cursor + 1)
              } else {
                pb.run(s, { step: true })
                inspect('Pipeline')
              }
            }}
          >
            <StepForward />
          </button>
          {t && !t.complete && (
            <button className="icon" title="Stop generation and drain" aria-label="Stop" onClick={pb.stop}>
              <Square />
            </button>
          )}
          <select
            aria-label="Playback speed"
            title="Guided follows one packet, holding each decision for two seconds. Choose a multiplier for continuous playback."
            value={pb.speed}
            onChange={(e) => {
              const value = e.target.value
              if (value === 'guided') inspect('Pipeline')
              else if (pb.speed === 'guided') pb.select(0)
              pb.setSpeed(value === 'guided' ? 'guided' : Number(value))
            }}
          >
            <option value="guided">Guided</option>
            {[0.001, 0.01, 0.1, 0.25, 0.5, 1, 2, 5, 10, 50].map((v) => (
              <option key={v} value={v}>
                {v}×
              </option>
            ))}
          </select>
          <time>
            {pb.speed === 'guided'
              ? `${((t?.now ?? 0) / 1e6).toFixed(3)} ms`
              : `${(t?.seconds ?? 0).toFixed(3)} s`}
          </time>
        </div>
        <div className="actions">
          <button
            className="compare"
            disabled={!t?.complete || (!dirty && !prepared)}
            onClick={compare}
            title={dirty ? 'Compare draft' : 'Run prepared comparison'}
          >
            <ArrowLeftRight />
            <span>Compare</span>
          </button>
          <button
            className="icon"
            title="Scenario files"
            aria-label="Scenario files"
            onClick={() => {
              notify('')
              open('Scenario files')
            }}
          >
            <FolderOpen />
          </button>
          <HelpMenu
            replay={() => {
              pb.play(false)
              switchLab(true)
            }}
          >
            <button
              className="icon"
              aria-label="Toggle theme"
              onClick={() => {
                theme(!dark)
                rememberTheme(!dark)
              }}
            >
              {dark ? <Sun /> : <Moon />}
            </button>
          </HelpMenu>
        </div>
      </header>
      {(pb.error || dirty || (t?.limited && t.cursor === t.events.length)) && (
        <div className={`banner ${pb.error ? 'error' : ''}`}>
          {pb.error ||
            (t?.limited && t.cursor === t.events.length
              ? 'Loop trace limit reached (20,000 packets). Stop to drain or reset.'
              : 'Draft changed. Playback uses the original settings.')}
          {pb.error ? (
            <button className="icon" aria-label="Dismiss" onClick={() => pb.setError('')}>
              <X />
            </button>
          ) : (
            dirty && <button onClick={() => pb.run(s)}>Restart with draft</button>
          )}
        </div>
      )}
      <div className="workspace">
        {left || tour.lesson ? (
          <aside className="leftpanel">
            <div className="paneltitle">
              <Activity />
              <h2>Traffic generator</h2>
              <button className="icon" aria-label="Collapse traffic" onClick={() => L(false)}>
                <PanelLeft />
              </button>
            </div>
            <section className="scroll">
              <Traffic {...editor} trace={dirty ? null : t} />
            </section>
            {grip('left')}
          </aside>
        ) : (
          <button className="rail" aria-label="Open traffic" onClick={() => panel('left')}>
            <PanelLeft />
            <span>Traffic</span>
          </button>
        )}
        <Topology draft={s} pb={pb} settings={() => open('Link settings')} inspect={inspect} />
        {right || tour.lesson ? (
          <aside className="rightpanel">
            <div className="paneltitle">
              <Settings2 />
              <h2>QoS policy</h2>
              <em>DUT2</em>
              <button className="icon" aria-label="Collapse policy" onClick={() => R(false)}>
                <PanelRight />
              </button>
            </div>
            <section className="scroll">
              <Policy {...editor} />
            </section>
            {grip('right')}
          </aside>
        ) : (
          <button className="rail" aria-label="Open policy" onClick={() => panel('right')}>
            <PanelRight />
            <span>Policy</span>
          </button>
        )}
      </div>
      <div className={`drawer ${bottom || tour.lesson ? 'expanded' : ''}`}>
        {(bottom || tour.lesson) && grip('bottom')}
        <div className="drawerbar">
          <button className="plain" onClick={() => B(!bottom)}>
            <span className="glow" />
            <h2>Inside DUT2</h2>
          </button>
          <Segments options={tabs} value={tab} set={inspect} />
          <button className="icon" aria-label="Toggle inspector" onClick={() => B(!bottom)}>
            {bottom ? <ChevronDown /> : <ChevronUp />}
          </button>
        </div>
        {(bottom || tour.lesson) && <Inspector draft={s} pb={pb} tab={tab} />}
      </div>
      {tour.welcome && <TourWelcome start={tour.next} skip={finishTour} />}
      {tour.lesson && <QosBot tour={tour} pb={pb} finish={finishTour} />}
      {modal && (
        <Modal title={modal} close={() => open('')}>
          {modal === 'Link settings' ? (
            <>
              <div className="form">
                <Num
                  label="Ingress Mbps"
                  value={s.input}
                  set={(v) =>
                    editor.edit((d) => {
                      d.input = v
                    })
                  }
                />
                <Num
                  label="Egress Mbps"
                  value={s.output}
                  set={(v) =>
                    editor.edit((d) => {
                      d.output = v
                    })
                  }
                />
                <Num
                  label="Propagation per link (ms)"
                  value={s.delay}
                  set={(v) =>
                    editor.edit((d) => {
                      d.delay = v
                    })
                  }
                />
                <Num
                  label="AQM random seed"
                  value={s.seed}
                  set={(v) =>
                    editor.edit((d) => {
                      d.seed = v
                    })
                  }
                />
              </div>
              <p>
                Store-and-forward Ethernet · 1,500 B IP MTU · static unicast default route. The wire rate
                includes padding, FCS, preamble and gap.
              </p>
            </>
          ) : (
            <>
              <p>
                Scenarios stay in this browser. Export JSON for a portable copy. Loading a scenario replaces
                the draft and clears playback.
              </p>
              <div className="actions">
                <button
                  onClick={async () => {
                    try {
                      await saveScenario(s)
                      notify('Saved locally.')
                    } catch (e) {
                      report(e)
                    }
                  }}
                >
                  Save locally
                </button>
                <button
                  onClick={async () => {
                    try {
                      load(await loadScenario())
                    } catch (e) {
                      report(e)
                    }
                  }}
                >
                  Load saved
                </button>
                <button
                  onClick={() => {
                    try {
                      exportScenario(s)
                    } catch (e) {
                      report(e)
                    }
                  }}
                >
                  Export JSON
                </button>
                <button onClick={() => load(blank())}>New playlist</button>
              </div>
              <label>
                Import JSON
                <input
                  type="file"
                  accept=".json"
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    if (!file) return
                    try {
                      load(await importScenario(file))
                    } catch (err) {
                      report(err)
                    }
                  }}
                />
              </label>
              <p role="status">{message}</p>
            </>
          )}
        </Modal>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
