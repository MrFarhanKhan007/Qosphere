# Qosphere: learn QoS one packet at a time

**Why does a voice call break up during a large download?** Both streams may need the same outgoing link at the same instant. Only one packet can transmit. Quality of service (QoS) is the set of decisions about **who waits, who goes next and what gets dropped**. It cannot make the link faster.

Qosphere is a browser-only virtual network. Simulated packets and DNS queries never leave the lab or change your computer's network settings. You do not need networking hardware, a server account or Python to use the lab.

```text
DUT1: traffic generator ---- 100 Mbps ----> DUT2: QoS router ---- 10 Mbps ----> DUT3: receiver
                         router ingress                         router egress
```

*DUT* means device under test. The speeds above are the opening example, not fixed limits.

**Start here:** [Open the app](#open-the-app) · [QosBot tutorial](#learn-with-qosbot) · [First experiment](#first-experiment-voice-vs-bulk-tcp) · [Follow one packet](#follow-one-packet) · [Build traffic](#build-traffic) · [Configure DUT2](#configure-dut2) · [Read results](#read-results) · [Ten labs](#ten-ready-to-run-labs) · [Troubleshooting](#troubleshooting) · [Tests](#run-the-tests)

## Open the app

If someone has given you a running Qosphere URL, open it and skip installation. To run the source yourself:

1. Install [Node.js 24](https://nodejs.org/) with npm. Open a terminal in the folder containing `package.json`.
2. Run `npm ci` once to install the locked dependencies, then `npm run dev`.
3. Open the **Local** URL printed by Vite, usually `http://localhost:5173`. Leave the terminal running. Press **Ctrl+C** there to stop it. On subsequent visits just run `npm run dev`.

Do not double-click `index.html`: the app needs a web server to load its simulation worker. If PowerShell blocks `npm.ps1`, use `npm.cmd` instead of `npm`.

## Learn with QosBot

The **Welcome to Qosphere** screen introduces the lab and QosBot before the first step. Choose **Start first lab** to begin or **Skip tutorial** to explore on your own.

QosBot highlights one part of the lab at a time. Click **Next** to read on. When a step asks you to do something, use the highlighted control itself. You’ll enable QoS, explore queueing and scheduling, then follow a real simulated voice packet through Q0 to DUT3. QoS off still sends traffic; turning it on activates the policy.

Choose **Skip tutorial** or press **Escape** at any point. The browser remembers skipping or finishing the tutorial when local storage is available. If it’s blocked, the lab still works but the welcome screen and theme may reset on reload. To repeat the tutorial, click **?** in the top bar or choose **Replay tutorial** in the menu. Confirm to start a separate practice session. Leaving practice returns you to your original draft and playback position. Choosing **No, stay here** does not start practice.

The **☰** button to the right of the theme switch opens **QoS Theory**, **Experiment Guide**, **QoS Glossary**, **Help & Shortcuts**, and **About the Author**. Use **Back to lab** to return. Opening a page pauses a running simulation.

## First experiment: Voice vs Bulk TCP

Start with the unedited opening screen. If you just finished the first-visit tutorial, select a different experiment and then **Voice vs Bulk TCP** to restore its baseline. **Before pressing Run**, predict whether every voice packet will make it through.

1. The left panel shows two **Simultaneous** flows. Voice sends 50 packets/s of 200 bytes. Bulk TCP sends 1,000 packets/s of 1,500 bytes. Together they offer **12.08 Mbps** of IP traffic to a **10 Mbps** output. The input is fast enough; the output is the bottleneck.
2. Leave **Enable QoS** off. Press **Run**. The default **Guided** mode follows one packet, showing each decision for about two seconds. After its first journey, change **Guided** to **1×** to finish at normal speed. Open **Queues** below the topology. A single first-in, first-out (FIFO) queue can hold 64 waiting packets. Once full, it drops new arrivals regardless of importance. This is **tail drop**.
3. Wait for **Complete**. Open **Statistics**. Find **Flow 1**, not just Total. Then click **Compare in the top toolbar**. This runs the prepared alternative on the same traffic. The lower **Compare** tab displays both sets of results; it does not start a run.
4. In the alternative, DUT2 matches voice by its IP label, **DSCP 46**, also called **EF**. Voice enters Q0, everything else Q1. Strict priority serves Q0 first when both queues can transmit. Neither policing nor shaping is needed here.

Reference results for the unchanged built-in example, including the final drain:

| Observation | A: QoS off | B: priority for voice |
|---|---:|---:|
| Voice generated | 250 | 250 |
| Voice received | 223 | 250 |
| Voice loss | 10.8% | 0% |
| Mean voice latency | 74.75 ms | 2.85 ms |
| Total packets dropped | 937 | 911 |

**Why isn't voice delay zero?** The router finishes a frame already on the wire. Both links also take time to transmit and propagate the packet. The priority policy changes the order of service, not the link speed. Notice that bulk traffic can still lose packets. These numbers describe this simulation, not a guarantee about real equipment.

## Follow one packet

**Guided** opens the pipeline and highlights the packet being explained. Follow its numbered badge from DUT1, across the link, through each decision on DUT2 and on to DUT3 or a drop. The bar above the devices shows the current step's reading time. Several decisions can happen at the same simulated millisecond, so the clock can stand still while the steps advance. Other packets still compete for service and appear in Events. After delivery or a drop, Guided follows the next newly generated packet, or remaining traffic if generation has ended. Packet numbers can therefore jump. Switch to a numeric speed at any point to finish a long run without resetting it.

For a fresh copy of an experiment, pick another experiment from the top menu and switch back. **Reset playback** alone keeps your current configuration, including the alternative policy if you just compared it.

1. On a fresh **Voice vs Bulk TCP** screen, select **Voice** in the right panel's **Classification** section. Set **Ingress DSCP** to `34` and click **Done**. Editing a policy enables QoS in the draft.
2. Press **Step** (the arrow with a vertical bar next to Run) before running. This pins packet **#1**. Click **Next for #1** in the lower drawer to advance only to that packet's next decision. Other packets can move between its steps.
3. Watch **Classify** match EF `46`, **Mark** change it to AF41 `34`, **Forward** reduce TTL from 64 to 63 and **Queue** put it in Q0. It stays in Q0 because the Voice class explicitly assigns that queue. Rewriting a label does not run classification a second time.
4. Click the packet ID below the stages to see the decision history up to this instant. Expand **Current frame bytes** for its reconstructed header and payload. In **Queues**, select a waiting ID. In **Events**, search `#1`, `Policer`, `Tail drop` or a class name. Click a row to jump to that decision. **First drop** and **First shaping delay** are shortcuts when such events exist.

| Control | What it does |
|---|---|
| Run, Pause, Resume, speed | Use Guided for individual decisions, `0.001×` for continuous slow motion or `10×` for a whole run. Speed does **not** change packet rates or results. |
| Step during playback / Prev | Advance or reverse one global event. Several decisions can share a timestamp. |
| Next for #… / Unpin | Follow one packet or return to the latest event. A dropped packet ends at the drop point. |
| Timeline / Replay | Scrub recorded decisions or replay a finished run. Replay is not a new experiment. |
| Stop | Keep exactly the packets generated up to the cursor, even if several share a timestamp. Let the remaining queued and in-flight packets finish. This is **draining**. |
| Reset playback | Clear the recorded run and comparison, keeping the draft. |
| Panel buttons, divider handles | Collapse either side or the bottom drawer. Drag dividers on a desktop. Narrow screens use side panels that open over the canvas. |
| Link labels / gear, zoom, sun or moon | Change link speeds, propagation and random seed; change the view scale or switch theme. Theme is remembered locally. |

The dots identify flows, **not** priorities. Busy links can group packets visually; every individual event remains searchable. At normal speed an entire transmission can occur between two screen frames. Stepping is the reliable way to inspect it.

## Build traffic

### Pick a template

Select **New playlist** from the experiment menu. Flow 1 already contains RTP Voice. Click a library tile and **Add to Flow …**, or use **Add packet** inside a flow. Click a packet **inside a flow** to change only that use. **Reset to template** removes that override. The `X` removes a member from the flow, not its library definition.

| Built-in | Default IPv4 IP bytes | Default pacing | What it represents |
|---|---:|---|---|
| RTP Voice | 200 | 50/s, every 20 ms | PCMU voice, 160 samples per packet, UDP destination 5004, EF 46 |
| RTP Video | 1,346 | 750/s | Raw video, 30 packets per frame, 25 frames/s, UDP 5006, CS3 24 |
| BGP Keepalive | 59 | One every 30 s | A 19-byte keepalive inside an assumed established TCP session to port 179, CS6 48 |
| Bulk TCP | 1,500 | 1,000/s | TCP data to port 443, best effort 0; no actual download |
| DNS Query | 57 | 1/s | UDP to port 53 asking for the IPv4 address of `example.com`, best effort 0 |

These are lab defaults, not mandatory protocol markings. A stream sends its first packet at its start. A five-second BGP window therefore contains **one** keepalive. Increasing playback speed does not add any. The lab limits this template to one per second. Fixed protocol sizes are derived; use a UDP or TCP template to choose your own length.

**Custom:** create up to five shared definitions in addition to the five built-ins. **Custom** starts with IPv4 UDP, 512 IP bytes, 100 packets/s, TTL 64, no VLAN and DSCP 0. Alternatively open a built-in and **Clone as custom**. Choose the packet family before editing its fields; changing family loads that family's defaults. Click a custom tile to add it or edit the shared template. A per-flow override is a separate copy. Detach the template from every flow before deleting it.

### Make a three-flow playlist

1. Choose **New playlist**, leave Voice in Flow 1 and click **Add flow** twice.
2. Click **Custom**, accept the UDP defaults and choose **Add to Flow 1**. Click the new **Custom 1** tile and add it to Flow 2 as well.
3. Add **BGP Keepalive** to Flow 2 and **DNS Query** to Flow 3. Leave each flow at five seconds. Click its clock/ellipsis to change name, duration, enable state, solo, duplicate or delete. **Solo** disables the other flows; re-enable them individually.
4. Select **Playlist** and **Repeat**, set **Total passes** to `2`, then Run. Inspect **Statistics**. You should see **1,500**, **1,002** and **10** packets sent by the three flows, respectively. That is **2,512** packets over 30 seconds of generation.

| Virtual time, first pass | Active flow | Calculation |
|---|---|---|
| 0 to just before 5 s | 1: Voice + Custom 1 | `5 × (50 + 100) = 750` |
| 5 to just before 10 s | 2: BGP + Custom 1 | `1 + 5 × 100 = 501` |
| 10 to just before 15 s | 3: DNS | `5 × 1 = 5` |

**Playlist** advances when the duration expires, skipping muted flows. It does not wait for the last packet to arrive at DUT3. Queue contents and token balances survive transitions. **Once** plays one pass, **Repeat** includes the first pass in its count, and **Loop** continues until Stop or the trace limit. **Simultaneous** lets flows overlap. Use the clock/ellipsis to set their start offsets. Inside either mode, the members of a flow have independent clocks; they do not take turns.

### Size a workload and create congestion

- `pps` means packets per second. `Interval in ms = 1,000 / pps`. These are two views of the same setting. `IP Mbps = pps × IP bytes × 8 / 1,000,000`. For 5 Mbps using 1,250-byte packets, enter `500` pps.
- **Peak offered load** adds the rates of overlapping streams. **Wire** is higher because Ethernet also carries headers, padding, framing and gaps. For example, 50 voice packets/s give **0.080 Mbps IP** but **0.0952 Mbps on wire**. The preview is not measured throughput.
- To see a queue grow, make the combined wire rate exceed the output link while keeping the input faster. Click **10 Mbps** on the canvas to edit that link. If the input itself is too slow, traffic waits at DUT1 before reaching the router.
- IP size includes the IP and transport headers. Use addresses of the same family, for example `192.0.2.10` to `198.51.100.10` or `2001:db8:1::10` to `2001:db8:2::10`. The IPv6 header is 20 bytes longer. TTL (IPv6 hop limit) is reduced once; set `1` to demonstrate expiry.

## Configure DUT2

Think of a **class** as a rule, a **queue** as a waiting line and a **scheduler** as the decision about which line goes next. Multiple classes can share a queue. A high marking alone does not guarantee preferential treatment.

```text
Receive -> trust and classify -> ingress police -> mark -> route
        -> queue mapping and admission -> wait for shaping credit
        -> scheduler selection -> egress mark -> transmit -> receive at DUT3
```

**Enable QoS** is the master switch. Off means a single 64-packet FIFO, not unlimited capacity. Editing a policy setting enables the draft. All changes apply to a **new run**, not to packets already recorded.

### 1. Classification: identify traffic

Click **Add class**. Enter a name, choose **All** (every condition must match) or **Any** (one is enough), add conditions and select a queue. **Move up/down** changes precedence. The **first enabled matching class wins**. The final default class catches everything else and cannot be removed. Put specific rules above broad ones.

| Field | Example input | Meaning |
|---|---|---|
| DSCP | `46` or `10,12,14,32-39` | Six-bit IP service label, 0–63. Enter numbers, not `EF`. |
| Precedence | `5` | Top three bits of DSCP. EF 46 has precedence 5. |
| VLAN, PCP | `20`, `5` | VLAN identifies the tag; PCP is its three-bit priority, 0–7. VLAN `0` in this builder means **untagged**. Absent PCP does not match PCP 0. |
| Priority | `5` | Device-internal metadata set by trust or an override, not an on-wire field. |
| Src/Dst IP | `192.0.2.0/24`, `2001:db8::/32` | Exact IP or a prefix. `/24` fixes the first 24 bits. |
| Src/Dst MAC, EtherType | `02:00:00:00:01:01`, `2048` | Ethernet addresses and inner protocol number; IPv6 is `34525`. |
| Protocol, Src/Dst port | `TCP`, `179` or `5000-5999` | TCP, UDP, ICMP or ICMPv6. ICMP has no transport ports. |
| TCP flags | `16` | Exact decimal flag value, here ACK. It is not a bit-subset test. |
| ICMP type/code | `8` / `0` | IPv4 echo request. IPv6 echo request is `128` / `0`. |
| Ingress, Logical interface | `in0`, `in0.20` | Physical ingress and its VLAN-specific logical interface. |
| Fragmented | `no` | This version generates only unfragmented packets. |

**Try it:** add a class called `Control`, match **All** of Protocol `TCP` and Dst port `179`, and assign Q0. Add BGP and bulk TCP to one flow. Both are TCP, but only BGP should match. Change to **Any**: now bulk TCP matches too. This is header matching, not deep application inspection.

**Trust vs marking:** Trust DSCP initially maps groups of eight DSCP values to one internal priority (`46 → 5`). Trust PCP copies the tag priority by default. **Map** edits these trust tables. **Untrusted** starts priority at 0 without deleting the original DSCP. To see the difference, match **Priority 5**, not **DSCP 46**.

**Class actions:** optionally override internal priority, include/exclude this class from the shared policer, and rewrite ingress or egress DSCP/PCP. Ingress precedence replaces only the top three DSCP bits; choose it *instead of* a full ingress DSCP rewrite. ECN is preserved. Optional **DSCP to PCP** or **PCP to DSCP** translation uses a shared table after ingress marking and requires a VLAN tag. Egress marking happens **after** queue selection.

### 2. Traffic conditioning: police, shape, both or neither

Use the two independent switches under **Traffic conditioning**. Click the name/settings icon to edit values. For these examples, keep QoS on and any extra per-queue shapers off.

| Ingress policer | Egress shaper | What to look for |
|---|---|---|
| Off | Off | Classification, marking and scheduling alone |
| On | Off | Immediate pass, remark or drop at ingress |
| Off | On | Waiting for credit at egress; a full buffer can still drop |
| On | On | Policing first, then shaping of surviving traffic |

**Token buckets:** think of each token as permission to send one IP byte. A bucket starts full, refills at a rate and cannot store more than its burst allowance. At **1 Mbps**, it earns **125,000 bytes/s**. A 1,500-byte packet needs **12 ms** of refill after an empty bucket. A larger burst permits a longer initial rush; it does not raise the sustained rate.

- **srTCM** is the single-rate, three-color meter. CIR is the committed information rate in Mbps. Refill goes to CBS (committed burst size in bytes) first, then EBS (excess burst size). Enough committed credit means **green/conform**; only excess credit means **yellow/exceed**; neither means **red/violate**.
- **trTCM** uses independent committed and peak buckets. PIR (peak information rate) must be at least CIR. PBS is peak burst size. Insufficient peak credit is red. Otherwise committed credit determines green vs yellow; green consumes both.
- Choose **Pass**, **Remark** to a new DSCP, or **Drop** per color. A color is internal metadata, not an automatic header rewrite. The default yellow action remarks to DSCP 10. A later class mark can overwrite it.
- **Shaping** waits for tokens instead of assigning a color. Set rate and burst for the whole egress or an individual queue. If both apply, both need enough credit. Use a burst at least as large as the largest packet in your scenario.

**Try it:** choose **Police vs shape**, Run, then Compare. In A look for `Policer` drops. In B look for **First shaping delay**, bulk queue growth and tail drops. To try both, leave the shaper enabled and also enable the policer. Use a lower shaping rate than CIR, such as 2 Mbps vs 5 Mbps, so surviving traffic can still build a queue.

### 3. Queueing: decide where packets wait

Select **Queueing**. Add up to eight queues total. Open a queue to set its name, packet or byte limit, admission algorithm and optional shaper. A queue contains waiting packets, **not** the packet already transmitting. A 3,000-byte queue can hold two 1,500-byte packets.

**Mapping order:** a specific queue in a class wins. To try table mapping, change **Queue assignment** in that class to **Use mapping**. In **Queueing → mapping**, choose Priority, DSCP or PCP. Enter the destination queue **number** for each input. Example: set DSCP 46 to `0`, DSCP 0 to `1`. A missing PCP falls back to Q0 in this model. Removing the last queue reassigns its references to Q0.

| Admission algorithm | Decision |
|---|---|
| Tail drop | Drop only when the incoming packet would exceed the hard limit. |
| RED | Random Early Detection uses smoothed queue depth. Below minimum: no early drop. Between thresholds: increasing probability. At or above maximum: forced drop. |
| WRED | Weighted RED selects a different threshold/probability curve by meter color or DSCP group. For DSCP groups, red is checked first, then yellow, then green. |

Use `0 ≤ min < max ≤ limit` in the queue's units. The average-depth weight controls smoothing: `1` tracks current depth; `0.1` reacts more slowly. **Max P** is a percentage, not a fraction. The event explanation shows the calculated probability and seeded draw. The same seed and settings reproduce the decisions.

**ECN** (Explicit Congestion Notification) lets an eligible early indication mark instead of discard. In the packet editor, `0` means Not-ECT, `1` ECT(1), `2` ECT(0), `3` CE (congestion experienced). On the queue, enable ECN with RED/WRED. An ECT packet may arrive with CE. Not-ECT traffic still drops, as do forced congestion and hard overflow cases. The simulated sender does not slow down in response.

**Small ECN exercise:** start with **New playlist**, remove Voice and add Bulk TCP. Set the flow duration to `0.01` seconds, packet ECN to `2`, and output link to `1` Mbps. Edit Q1: use **bytes**, limit `3000`, **RED**, average weight `1`, min `0`, max `3000`, Max P `100`, ECN on. Leave the seed at `42`. Run: expect **10 sent, 3 received, 7 tail drops and 1 new CE mark**. One packet was transmitting while two waited.

### 4. Scheduling: choose who transmits

In **Scheduling**, choose a scheduler. Rules apply only when the output is free; a packet already transmitting cannot be interrupted. A queue with insufficient shaping credit is temporarily ineligible.

| Algorithm | Knob | What it shares |
|---|---|---|
| SP: strict priority | Rank, 0 highest | Highest eligible rank first; ties use queue order. A busy high-priority queue can starve others. |
| RR: round robin | None | One packet per eligible queue per visit. |
| WRR: weighted round robin | Weight | Up to that many packets per visit. A 3:1 ratio is a packet ratio under contention, not a guaranteed Mbps split. |
| DRR: deficit round robin | Quantum in bytes | Credit carries over until a head packet fits. Empty queues lose credit. Equal quanta tend toward equal bytes for continuously backlogged queues. |

For example, alternating 200-byte and 1,500-byte packets gives each queue half the *packets* but not half the *bytes*. Compare RR and DRR in **Three competing flows**. To limit a priority queue, set its **per-queue egress shaper** under Queueing.

## Read results

The canvas reports the current run. The lower drawer can show the pipeline, raw events, waiting queues, statistics or two runs side by side. Click DUT1, DUT2 or DUT3 to open Events, Queues or Statistics respectively.

| Metric | How to interpret it |
|---|---|
| Sent / received / drops | Generated, delivered to DUT3, or discarded with a reason. Before drain, the difference is still in the network. After drain, sent = received + drops. |
| Loss | Drops divided by sent, reported after drain. A dash means unavailable, not zero. |
| Throughput | Delivered IP bits divided by elapsed virtual time, including drain, in decimal Mbps. Wire speed includes overhead, so the two numbers differ. |
| Mean latency / p95 | Delay from generation to reception in milliseconds. At least 95% of delivered packets have delay at or below p95. |
| Jitter | Mean absolute difference in successive delivered delays within each stream. Needs two samples. This is not the RTP jitter estimator. |
| CE | Delivered packets newly marked CE, not packets already carrying CE. |
| Queue depth / peak / head age | How many packets wait now, the most that waited and the age of the first waiting packet. The time-weighted mean is different from RED's smoothed admission depth. |

**Read rows separately.** A flow can mix several streams. `Stream 2.1` is the first member of Flow 2. Classes count packets reaching classification; queue rows count packets offered to that queue. A policer drop never reaches a queue. Do not add the flow, class and queue totals together.

**Compare your own policy:** complete A, then edit just one setting. The draft banner means the displayed run is unchanged. Click the **top Compare** to run B; **Restart with draft** instead discards A. Keep rates, offsets, sizes, links and seed unchanged to isolate policy effects. A changed-input comparison cannot establish that policy alone caused the difference.

## Ten ready-to-run labs

Pick a lab, leave its settings untouched, Run to completion, then click the top Compare. Some labs deliberately use unrealistic traffic rates to keep both queues busy.

| Experiment | A vs B | Question to answer |
|---|---|---|
| Voice vs Bulk TCP | FIFO vs EF priority | How many voice packets arrived, and how long did they wait? |
| QoS off vs on | Bypass vs classification, marking and policing | Did a drop happen at ingress or at a full buffer? |
| SP vs WRR | Strict priority vs equal packet weights | Did bulk get any service **before** the high-priority stream stopped? |
| WRR weights | 1:1 vs 3:1, equal packet sizes | Does the busy-period service ratio follow the weights? |
| Police vs shape | Ingress drop vs egress delay | Where do packets wait, and what still drops? |
| Tail drop vs WRED | Full queue vs DSCP-specific curves | Why can WRED discard packets before the queue fills? |
| DSCP vs PCP | Two conflicting markings | Which stream gets Q0 when you change the match field? |
| Trust boundary | Trust DSCP vs untrusted | Why does internal priority change when raw DSCP does not? |
| Three competing flows | RR vs DRR | Compare large-packet stream counts with their delivered Mbps. |
| Priority starvation | Uncapped vs shaped priority queue | Can a rate cap restore service to the other queue? |

Use Events or pause just before the generation window ends to study contention. Low-priority packets may eventually arrive **during drain** even if they received no service during overload.

## Save, share and reset

Open the **folder icon → Scenario files**. **Save locally** writes one scenario to this browser's IndexedDB, replacing the previous save. **Load saved** restores it. For multiple scenarios or another computer, use **Export JSON** and **Import JSON** (maximum 500 KB). A saved scenario contains settings, traffic and seed, not a recording. Replay history lives only in memory. Loading, reloading or selecting another lab clears playback. Keep exported copies before replacing a draft.

## Troubleshooting

| Symptom | Check |
|---|---|
| No queue growth or drops | Use Simultaneous, overlap start times and exceed egress capacity. Lower the egress rate, not playback speed. |
| All traffic goes to one queue | Enable QoS, inspect rule order and **Classify**, verify matching packet fields and check for a class queue override. |
| PCP never matches | Edit the packet in its flow, set VLAN to 1–4094, then choose PCP 0–7. |
| A new class never matches | Move it before a broader rule. Check All vs Any, DSCP numbers and IP family. |
| A control appears unchanged | Check the draft banner. Replay repeats the old trace. Compare or restart to apply edits. |
| Simulation worker failed to load | Check your connection and retry Run or Step. If the site was just updated, export your scenario and reload the page. |
| Compare is unavailable | Finish or drain the run. For a custom scenario, make a draft change after A. The lower tab only displays results. |
| Run rejects a flow or threshold | Populate or disable empty flows, leave one enabled, fix invalid rates, ensure PIR ≥ CIR, check burst sizes and queue thresholds. |
| Trace limit reached | Limit is **20,000 generated packets**, not events. Reduce pps, duration or passes. In Loop, Stop to drain or reset. |
| A panel is missing | Use its side rail or lower chevron. On small screens scroll the drawer horizontally or vertically. |

## Accuracy and boundaries

Qosphere uses a deterministic, store-and-forward teaching profile, not a specific vendor ASIC. A static unicast default route and fixed next hop represent DUT2. No dynamic routing, neighbor discovery, real BGP sessions, fragmentation generation, MPLS, shared buffers or closed-loop TCP congestion control. A normal link-local OSPF Hello is not a routed preset. Packet inspection reconstructs Ethernet and IP headers with checksums, excluding padding and FCS from the hex view. The link timing includes minimum frame size, FCS, preamble and interframe gap. Maximum IP size is 1,500 bytes.

Virtual time is measured in integer nanoseconds. Simultaneous events use completion, arrival/flow boundary, generation/transmit start and then scheduler order, with insertion order breaking ties. IP bytes are charged for policing, shaping, byte queue limits and DRR. Meters start full and are color-blind. RED uses pre-arrival exponentially weighted depth, idle decay in 1,500-byte periods and a count-adjusted probability between thresholds. WRED shares the queue average and keeps separate counts by profile. This is one explicit choice, not a universal implementation.

Further reading: [DiffServ model](https://www.rfc-editor.org/rfc/rfc3290.html), [service classes](https://www.rfc-editor.org/rfc/rfc4594.html), [srTCM](https://www.rfc-editor.org/rfc/rfc2697.html), [trTCM](https://www.rfc-editor.org/rfc/rfc2698.html), [ECN](https://www.rfc-editor.org/rfc/rfc3168.html), [BGP KEEPALIVE](https://www.rfc-editor.org/rfc/rfc4271.html#section-4.4), [PCMU voice](https://www.rfc-editor.org/rfc/rfc3551.html), [raw RTP video](https://www.rfc-editor.org/rfc/rfc4175.html).

## Run the tests

The app needs only Node and npm for local development. For **all** checks, also install Python 3 with Tkinter/Tcl 8.6 and `tcltest` (tested on Python 3.13), and a Playwright browser. No Python packages or graphical Tk window are needed. Run from the project root after `npm ci`.

```powershell
# If Chrome is already installed, use it for this PowerShell session:
$env:PLAYWRIGHT_CHANNEL = 'chrome'
npm run test:all
```

Alternatively, in a fresh terminal **without** that environment variable, run `npx playwright install chromium` once and then `npm run test:all`. The browser suite starts its own production preview on `127.0.0.1:4175`; leave that port free. All suites report failures with nonzero exit status.

| Command | What it checks |
|---|---|
| `npm run test:types` | TypeScript checks for the test harness |
| `npm test` | [Native tests](tests/lab.test.ts): simulation decisions, packet fields, conservation, deterministic replay and checkpoints |
| `npm run test:python` | [Python unit checks](tests/test_units.py): independent packet decoding and arithmetic, classifiers, input rejection and boundary cases. They call the actual TypeScript modules through Node. |
| `npm run test:tcl` | [Tcl validation](tests/validation.tcl): all ten A/B pairs, flow modes, terminal accounting, rates, markings and loss causes. Python starts a headless Tcl interpreter; Tcl makes the assertions on [Node measurements](tests/lab-results.mjs). |
| `npm run test:browser` | Production build, [lab tests](tests/browser.spec.ts) and [onboarding tests](tests/onboarding.spec.ts) covering the worker, controls, replay, persistence, mobile layout, QosBot and learning pages |

With standalone Tcl installed, `tclsh tests\validation.tcl` runs the same validation without Python. If `python` is not on PATH, activate your Python environment first. A missing `tkinter` means that Python distribution lacks Tcl/Tk; install its Tcl/Tk component or use standalone Tcl. To rerun one browser test after a build, use `npx playwright test -g "playlist"`.

## Deployment and monitoring

Run `npm run build`, then `npm run preview` to check the site locally. The [hosted lab](https://qosphere.vercel.app/) uses Vercel’s Vite preset, build command `npm run build` and output directory `dist`. No backend, credentials or manual environment variables are needed.

Production HTTPS builds use [Vercel Web Analytics](https://vercel.com/docs/analytics/privacy-policy) for visitors and page views and [Speed Insights](https://vercel.com/docs/speed-insights/privacy-policy) for browser performance. Qosphere removes query strings and fragments from reported page URLs and does not pass packet data, policies or scenario files to either SDK. Development and local HTTP previews skip collection.

Enable **Analytics** in the Vercel project before deploying. The lab is reported as `/` and the five learning pages as `/theory`, `/experiments`, `/glossary`, `/help` and `/author`. Running packets, changing policies and replaying the tutorial are not additional page views. Check **Speed Insights** for site performance and the lab’s **Statistics** tab for simulated traffic.
