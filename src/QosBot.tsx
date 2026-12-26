import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { ArrowRight, Bot, Check, MousePointerClick } from 'lucide-react'
import type { Playback } from './usePlayback'
import { hasSeenTutorial, rememberTutorial } from './browserStorage'
import { Modal } from './controls'

type Lesson = {
  target: string
  title: string
  text: string
  task?: string
  waitForPacket?: boolean
  advancePacket?: boolean
}

const lessons: Lesson[] = [
  {
    target: '.network',
    title: 'Meet your three devices',
    text: 'DUT1 sends voice and download packets, DUT2 decides who goes first, and DUT3 receives them. We’ll give the voice call priority at DUT2.',
  },
  {
    target: '.leftpanel .library',
    title: 'Choose what to send',
    text: 'These are packet templates. Voice sends small, frequent packets. Bulk TCP represents a large download. Both are already set up for you.',
  },
  {
    target: '.leftpanel .segments',
    title: 'Make the flows compete',
    text: 'Playlist sends one flow after another. Simultaneous sends both together. Here they need 12.08 Mbps, but the outgoing link offers only 10.',
  },
  {
    target: '.rightpanel .master',
    title: 'Give DUT2 a policy',
    text: 'With QoS off, packets still flow, but they all wait in one line. Turn on QoS to let the router treat voice differently.',
    task: 'Switch on “Enable QoS”',
  },
  {
    target: '.rightpanel [data-guide="class-0"]',
    title: 'Recognize voice traffic',
    text: 'This rule reads a number in the IP header called DSCP. A value of 46 means EF in this lab. A match sends the packet to queue Q0. Other packets go to Q1.',
  },
  {
    target: '.rightpanel [data-option="Queueing"]',
    title: 'Find the waiting lines',
    text: 'A class identifies traffic. A queue holds packets while the outgoing link is busy.',
    task: 'Select Queueing',
  },
  {
    target: '.rightpanel [data-guide="queue-0"]',
    title: 'Read a queue',
    text: 'Q0 holds up to 64 waiting packets. Tail drop means the next arrival is discarded if the queue is full. A queue number alone doesn’t guarantee priority.',
  },
  {
    target: '.rightpanel [data-option="Scheduling"]',
    title: 'Choose who goes next',
    text: 'The scheduler decides which queue gets the next turn when the link is free.',
    task: 'Select Scheduling',
  },
  {
    target: '.rightpanel .scroll > label > select',
    title: 'Strict priority is ready',
    text: 'SP means strict priority. Q0 has the best rank, so eligible voice packets go before waiting downloads. A packet already transmitting finishes first.',
  },
  {
    target: '.rightpanel [data-guide="policer"]',
    title: 'Policing checks incoming traffic',
    text: 'A policer can drop or relabel traffic that exceeds a rate. Leave it off for now so we can study priority on its own.',
  },
  {
    target: '.rightpanel [data-guide="shaper"]',
    title: 'Shaping paces outgoing traffic',
    text: 'A shaper makes packets wait for permission to send. It works independently of policing. We’ll leave both off for this example.',
  },
  {
    target: '.transport [aria-label="Step"]',
    title: 'Generate your first packet',
    text: 'Step starts the actual simulation and pauses on the first packet. We’ll follow this one instead of watching thousands go by.',
    task: 'Press Step',
    waitForPacket: true,
  },
  {
    target: '[data-guide="step-packet"]',
    title: 'Follow packet #1',
    text: 'This control advances just the packet you’re following. Other traffic still competes in the background.',
    task: 'Press Next for #1',
  },
  {
    target: '[data-stage="Ingress"]',
    title: 'Entering the router',
    text: 'DUT1 has started sending the voice packet. Each Next now advances one real decision for this packet.',
    advancePacket: true,
  },
  {
    target: '[data-stage="Classify"]',
    title: 'The rule matched',
    text: 'DUT2 found DSCP 46 and selected Voice. The policer is off, so the next decision is marking.',
    advancePacket: true,
  },
  {
    target: '[data-stage="Mark"]',
    title: 'Check the marking',
    text: 'The rule leaves EF (46) unchanged. Marking can rewrite a label, but matching a class does not automatically change it.',
    advancePacket: true,
  },
  {
    target: '[data-stage="Forward"]',
    title: 'Forward toward DUT3',
    text: 'The router chose its outgoing interface, out0. It also reduced the packet’s hop count from 64 to 63.',
    advancePacket: true,
  },
  {
    target: '[data-stage="Queue"]',
    title: 'Your voice packet reached Q0',
    text: 'The Voice rule put this packet in Q0. The bulk download uses Q1. With shaping off, the scheduler can choose immediately.',
    advancePacket: true,
  },
  {
    target: '[data-stage="Schedule"]',
    title: 'Q0 gets the link',
    text: 'Strict priority selected Q0. The explanation below the stages shows which queues were actually ready at this instant.',
    advancePacket: true,
  },
  {
    target: '[data-stage="Egress"]',
    title: 'Leaving DUT2',
    text: 'Packet #1 is now transmitting on the 10 Mbps link. One more decision confirms delivery.',
    advancePacket: true,
  },
  {
    target: '.summary',
    title: 'Packet delivered!',
    text: 'You enabled QoS and followed voice through Q0. Delivered counts arrivals at DUT3. The counters include all flows, not just the packet you followed.',
  },
  {
    target: '.drawerbar .segments',
    title: 'Look inside DUT2',
    text: 'Use Events to search for a packet, Queues to see who is waiting, and Statistics to check voice delay and loss. Compare shows two runs side by side.',
  },
  {
    target: '.transport select',
    title: 'You’re ready to explore',
    text: 'Guided explains one decision at a time. Choose 1× to finish a whole experiment. Use ? to practice again or open the menu for QoS theory and more experiments.',
  },
]

export function TourWelcome({ start, skip }: { start: () => void; skip: () => void }) {
  return (
    <Modal
      title="Welcome to Qosphere"
      close={skip}
      actions={
        <>
          <button onClick={skip}>Skip tutorial</button>
          <button className="primary" onClick={start}>
            Start first lab <ArrowRight />
          </button>
        </>
      }
    >
      <div className="tour-welcome">
        <p>
          Qosphere is an interactive network lab. Watch packets move through a router and see how Quality of
          Service (QoS) decides which packets go first, wait, or get dropped.
        </p>
        <div>
          <Bot aria-hidden="true" />
          <p>
            <b>I’m QosBot. Let me walk you through your first lab.</b> You’ll help a voice call compete with a
            large download, then follow one voice packet to its destination.
          </p>
        </div>
      </div>
    </Modal>
  )
}

export function useTour(practice: boolean, packetReady: boolean) {
  const [step, setStep] = useState(() => (practice || !hasSeenTutorial() ? 0 : -1))
  const index = step - 1
  const lesson = lessons[index]
  const next = () => setStep(step + 1)
  useLayoutEffect(() => {
    if (lesson?.waitForPacket && packetReady) setStep(step + 1)
  }, [lesson, step, packetReady])
  function onTask(event: MouseEvent) {
    if (
      lesson?.task &&
      !lesson.waitForPacket &&
      event.target instanceof Element &&
      event.target.closest('button')?.closest(lesson.target)
    )
      next()
  }
  return {
    welcome: step === 0,
    index,
    lesson,
    next,
    onTask,
    end: () => {
      if (!practice) rememberTutorial()
      setStep(-1)
    },
  }
}

// Keep the card outside the spotlight, including when a panel scrolls or a phone rotates.
function position(target: HTMLElement, frame: HTMLElement, card: HTMLElement) {
  const rect = target.getBoundingClientRect()
  const x = Math.max(4, rect.left - 5),
    y = Math.max(4, rect.top - 5)
  const right = Math.min(innerWidth - 4, rect.right + 5)
  const bottom = Math.min(innerHeight - 4, rect.bottom + 5)
  Object.assign(frame.style, {
    left: `${x}px`,
    top: `${y}px`,
    width: `${right - x}px`,
    height: `${bottom - y}px`,
  })
  const gap = 14
  const w = card.offsetWidth
  const side = innerWidth - right >= w + 2 * gap || x >= w + 2 * gap
  const below = innerHeight - bottom >= y
  const available = side ? innerHeight : below ? innerHeight - bottom : y
  card.style.maxHeight = `${Math.max(112, available - gap * 2)}px`
  const h = card.offsetHeight
  const left = side ? (innerWidth - right >= w + 2 * gap ? right + gap : x - w - gap) : (x + right - w) / 2
  const top = side ? (y + bottom - h) / 2 : below ? bottom + gap : y - h - gap
  card.style.left = `${Math.max(gap, Math.min(left, innerWidth - w - gap))}px`
  card.style.top = `${Math.max(gap, Math.min(top, innerHeight - h - gap))}px`
}

export function QosBot({
  tour,
  pb,
  finish,
}: {
  tour: ReturnType<typeof useTour>
  pb: Playback
  finish: () => void
}) {
  const { lesson, index } = tour
  const card = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const last = index === lessons.length - 1
  useLayoutEffect(() => {
    const panel = card.current!
    const root = panel.closest('.app')!
    const target = root.querySelector<HTMLElement>(lesson.target)
    if (!target) {
      pb.setError(`QosBot couldn't find the control for “${lesson.title}”. Use ? to try again.`)
      finish()
      return
    }
    const action = lesson.task ? (target.querySelector('button') ?? target) : null
    const blocked: HTMLElement[] = []
    // Leave only the current task and QosBot reachable by pointer and keyboard.
    let branch: Element | null = action
    const overlay = panel.parentElement
    do {
      const parent: Element = branch?.parentElement ?? root
      for (const child of parent.children) {
        if (child instanceof HTMLElement && child !== branch && child !== overlay && !child.inert) {
          child.inert = true
          blocked.push(child)
        }
      }
      branch = parent
    } while (branch !== root)
    const update = () => position(target, frame.current!, panel)
    const reveal = () => {
      target.scrollIntoView({ block: innerHeight < 600 ? 'start' : 'nearest', inline: 'nearest' })
      update()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') finish()
    }
    const observer = new ResizeObserver(reveal)
    observer.observe(target)
    observer.observe(panel)
    reveal()
    panel.focus({ preventScroll: true })
    document.addEventListener('keydown', escape)
    window.addEventListener('resize', reveal)
    document.addEventListener('scroll', update, true)
    return () => {
      observer.disconnect()
      document.removeEventListener('keydown', escape)
      window.removeEventListener('resize', reveal)
      document.removeEventListener('scroll', update, true)
      blocked.forEach((el) => {
        el.inert = false
      })
    }
  }, [lesson])
  return (
    <div className="tour-overlay">
      <div ref={frame} className="tour-frame" aria-hidden="true" />
      <div
        className="tour-card"
        role="dialog"
        aria-label="QosBot tutorial"
        aria-describedby="lesson"
        ref={card}
        tabIndex={-1}
      >
        <div className="row">
          <b>
            <Bot /> QosBot
          </b>
          <small>
            {index + 1} of {lessons.length}
          </small>
          <button className="plain" onClick={finish}>
            Skip tutorial
          </button>
        </div>
        <div className="track">
          <div style={{ width: `${(100 * (index + 1)) / lessons.length}%` }} />
        </div>
        <div id="lesson" aria-live="polite">
          <h2>{lesson.title}</h2>
          <p>{lesson.text}</p>
          {pb.error ? (
            <p role="alert">{pb.error}</p>
          ) : (
            lesson.task && (
              <strong>
                <MousePointerClick />
                {lesson.task}
              </strong>
            )
          )}
        </div>
        {!lesson.task && (
          <button
            className="primary"
            disabled={lesson.advancePacket && !pb.canStepPacket}
            onClick={() => {
              if (last) return finish()
              if (lesson.advancePacket) pb.stepPacket()
              tour.next()
            }}
          >
            {last ? (
              <>
                Finish <Check />
              </>
            ) : (
              <>
                Next <ArrowRight />
              </>
            )}
          </button>
        )}
      </div>
    </div>
  )
}
