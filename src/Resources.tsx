import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  BookOpen,
  Bot,
  CircleHelp,
  FlaskConical,
  Github,
  LifeBuoy,
  Linkedin,
  List,
  Menu,
  UserRound,
} from 'lucide-react'
import { labs } from './labs'
import { Brand, Modal } from './controls'

const pages = [
  { hash: '#theory', title: 'QoS Theory', icon: BookOpen },
  { hash: '#experiments', title: 'Experiment Guide', icon: FlaskConical },
  { hash: '#glossary', title: 'QoS Glossary', icon: List },
  { hash: '#help', title: 'Help & Shortcuts', icon: LifeBuoy },
  { hash: '#author', title: 'About the Author', icon: UserRound },
]

export function useResourcePage() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const change = () => setHash(location.hash)
    window.addEventListener('hashchange', change)
    return () => window.removeEventListener('hashchange', change)
  }, [])
  return pages.find((page) => page.hash === hash)
}

export function HelpMenu({ children, replay }: { children: ReactNode; replay: () => void }) {
  const [open, show] = useState(false)
  const [confirm, ask] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    function outside(e: Event) {
      if (!menu.current?.contains(e.target as Node)) show(false)
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        show(false)
        trigger.current?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  function prompt() {
    show(false)
    ask(true)
  }
  return (
    <>
      <button className="icon" aria-label="Start tutorial" title="QosBot tutorial" onClick={prompt}>
        <CircleHelp />
      </button>
      {children}
      <div className="site-menu" ref={menu}>
        <button
          className="icon"
          ref={trigger}
          aria-label="Menu"
          title="Menu"
          aria-expanded={open}
          onClick={() => show(!open)}
        >
          <Menu />
        </button>
        {open && (
          <nav aria-label="Qosphere resources">
            <button onClick={prompt}>
              <Bot />
              Replay tutorial
            </button>
            {pages.map(({ hash, title, icon: Icon }) => (
              <a key={hash} href={hash} onClick={() => show(false)}>
                <Icon />
                {title}
              </a>
            ))}
          </nav>
        )}
      </div>
      {confirm && (
        <Modal
          title="Start the QosBot tutorial?"
          close={() => ask(false)}
          actions={
            <>
              <button onClick={() => ask(false)}>No, stay here</button>
              <button
                className="primary"
                onClick={() => {
                  ask(false)
                  replay()
                }}
              >
                Yes, start tutorial
              </button>
            </>
          }
        >
          <p>
            Practice enabling QoS and following a voice packet through DUT2. Your current lab will stay here,
            paused, until you return.
          </p>
        </Modal>
      )}
    </>
  )
}

const theory = [
  [
    'Why packets wait',
    'Two packets can reach a router before its output link is free. One must wait. If traffic keeps arriving faster than it leaves, the waiting line fills. QoS decides which traffic gets served first, not how fast the link can transmit.',
  ],
  [
    'Classification and trust',
    'Classification reads fields such as source address, protocol or DSCP. The first matching class wins. Trust decides which outside labels set the router’s internal priority. Untrusted traffic can still match a rule that reads the original DSCP.',
  ],
  [
    'Marking',
    'A rule can rewrite a label for the next device. For example, changing EF (46) to AF41 (34) changes the DSCP bits, not the ECN bits. A queue assigned by the matched class still wins over a mapping table.',
  ],
  [
    'Policing or shaping?',
    'A policer checks traffic on arrival and can pass, remark or discard a packet. A shaper holds outgoing traffic until it has enough credit. At 1 Mbps an empty bucket needs 12 ms to earn 1,500 bytes. Waiting can still cause a full queue to overflow.',
  ],
  [
    'Queueing and congestion',
    'Tail drop discards a packet that will not fit. RED can act earlier using average depth. WRED uses different thresholds by marking or meter color. With ECN enabled, eligible early indications can mark congestion instead of dropping a packet.',
  ],
  [
    'Scheduling and fairness',
    'Strict priority serves the highest eligible queue first and can starve another queue. RR and WRR allocate packet turns. DRR allocates byte credits. Alternating a 200-byte voice packet with a 1,500-byte download packet is fair by packet count, but not by bandwidth.',
  ],
]

const experiments = [
  'Compare Flow 1 loss and mean delay. Does prioritizing voice protect it without raising the link speed?',
  'Look in Events for the first drop. Did the policer reject the packet, or was its queue full?',
  'Pause before the end of generation. Does bulk traffic get a turn under strict priority? Try equal WRR weights.',
  'Compare 1:1 and 3:1 packet weights with equal packet sizes. Inspect service before the queues drain.',
  'Compare early policer drops with shaping delays. Look for tail drops behind the shaper.',
  'Check peak queue depth. Can WRED discard a packet before the hard limit?',
  'Follow the tagged voice packet. Its DSCP and PCP suggest different queues. Which rule wins in each run?',
  'Compare the Classify event with trusted and untrusted input. Check whether the raw DSCP actually changed.',
  'Compare bulk and video throughput under RR and DRR. Look at both packet counts and bytes.',
  'Check when the first bulk packet leaves. Does limiting the priority queue help before the voice stream stops?',
]
const glossary = [
  ['CIR / PIR', 'Committed and peak information rates. These are meter refill rates in Mbps.'],
  [
    'CBS / EBS / PBS',
    'Committed, excess and peak burst sizes. They limit how many bytes of credit a bucket can store.',
  ],
  [
    'DSCP / EF',
    'Differentiated Services Code Point: a six-bit IP label. Expedited Forwarding (EF) uses value 46.',
  ],
  [
    'DUT',
    'Device under test. In this lab DUT1 generates traffic, DUT2 applies policy and DUT3 receives traffic.',
  ],
  [
    'ECN / CE',
    'Explicit Congestion Notification. A Congestion Experienced mark can signal congestion on an eligible packet.',
  ],
  ['FIFO', 'First in, first out. Within one queue, the first packet admitted is the first one served.'],
  ['Ingress / egress', 'The incoming and outgoing sides of the router.'],
  [
    'Latency / jitter',
    'Latency is delivery time. Jitter here measures how much that delay changes between consecutive arrivals in a stream.',
  ],
  ['PCP', 'Priority Code Point: a three-bit label in a VLAN tag. An untagged frame has no PCP.'],
  ['RED / WRED', 'Random Early Detection and its weighted variant. Both can act before a queue fills.'],
  [
    'SP / RR / WRR / DRR',
    'Strict Priority, Round Robin, Weighted Round Robin and Deficit Round Robin. These choose the next queue to serve.',
  ],
  ['Throughput', 'The IP bits received at DUT3 divided by elapsed simulated time, displayed in Mbps.'],
]
const help = [
  [
    'Follow a single packet',
    'Press Step before starting, then Next for #1 to move between decisions. Select the packet ID to see its headers. Prev goes back one global event.',
  ],
  [
    'Playback looks frozen',
    'Guided holds each decision for two seconds. Several decisions can have the same clock time. Choose 1× or 10× to finish the entire run.',
  ],
  [
    'Find a decision quickly',
    'In Events, type #1 to find packet 1 or search by class or drop reason. First drop and First shaping delay jump straight to those events when available.',
  ],
  [
    'Compare a change',
    'Let the first run finish, then change just one setting. Use Compare in the top bar to run the new policy. The lower Compare tab displays results.',
  ],
  [
    'Keep a scenario',
    'Use the folder icon to save one scenario in this browser. Export JSON for a portable copy. A trace is not saved across reloads.',
  ],
  [
    'Keyboard navigation',
    'Tab and Shift+Tab move between controls. Enter or Space activates a button. Escape closes a menu or dialog, or skips the tutorial. Use the question mark in the top bar to replay it.',
  ],
]

function Author() {
  return (
    <>
      <div className="profile-heading">
        <span>FK</span>
        <div>
          <h2>Farhan Khan</h2>
          <p>Routing/IP Network Engineer at Ciena · Creator of Qosphere</p>
        </div>
      </div>
      <p>
        I built Qosphere to make it easier to see what happens between a packet entering a router and leaving
        it. A counter can tell you that a packet was dropped. I wanted a lab that could show you why.
      </p>
      <h2>Networks and software</h2>
      <p>
        At Ciena, I work on Layer 2 and Layer 3 protocols and validate large-scale IP infrastructure. My work
        ranges from troubleshooting BGP and OSPF to testing MPLS, QoS, ECMP and fast failure detection. I use
        automation and packet-level analysis to understand how systems behave under load.
      </p>
      <p>
        I started out as an Android development intern. That experience still shapes how I approach
        networking: build a small, repeatable experiment, inspect the evidence and change one thing at a time.
      </p>
      <h2>Beyond the lab</h2>
      <p>
        I captained my college chess team to victory and earned two golds, a silver and a bronze in university
        tournaments. I also enjoy football and cricket. Whether it’s a chess position or a routing decision, I
        like figuring out which choice changes the outcome.
      </p>
      <div className="social-links">
        <a href="https://www.linkedin.com/in/mrfarhankhan007/" target="_blank" rel="noopener noreferrer">
          <Linkedin />
          LinkedIn
        </a>
        <a href="https://github.com/MrFarhanKhan007" target="_blank" rel="noopener noreferrer">
          <Github />
          GitHub
        </a>
      </div>
    </>
  )
}

export function ResourcePage({ page, dark }: { page: (typeof pages)[number]; dark: boolean }) {
  const content =
    page.hash === '#theory'
      ? theory
      : page.hash === '#glossary'
        ? glossary
        : page.hash === '#experiments'
          ? labs.map((name, i) => [name, experiments[i]])
          : help
  return (
    <div className={`app resource-page ${dark ? 'dark' : ''}`} key={page.hash}>
      <header className="topbar">
        <a href="#lab">
          <ArrowLeft />
          Back to lab
        </a>
        <Brand />
      </header>
      <main>
        <nav aria-label="Learning pages">
          {pages.map(({ hash, title, icon: Icon }) => (
            <a key={hash} href={hash} aria-current={hash === page.hash ? 'page' : undefined}>
              <Icon />
              {title}
            </a>
          ))}
        </nav>
        <article>
          <h1>{page.title}</h1>
          {page.hash === '#author' ? (
            <Author />
          ) : (
            <>
              {page.hash === '#experiments' && (
                <p>
                  Choose a preset in the lab, switch to 1×, then Run. When it finishes, click Compare in the
                  toolbar to test the prepared alternative on the same traffic.
                </p>
              )}
              {content.map(([title, description]) => (
                <section key={title}>
                  <h2>{title}</h2>
                  <p>{description}</p>
                </section>
              ))}
            </>
          )}
        </article>
      </main>
    </div>
  )
}
