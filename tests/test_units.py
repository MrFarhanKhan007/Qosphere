"""Independent checks against Qosphere's TypeScript modules, not a Python simulator."""

import ipaddress
import json
import struct
import subprocess
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
IMPORTS = """
import {readFileSync} from 'node:fs'
import {blank, template, newFlow, queue, validate, preview, wireBytes} from './src/model.ts'
import {classify, scheduler, makeMeter, makeAQM} from './src/qos.ts'
import {encode} from './src/packets.ts'
import {simulate} from './src/engine.ts'
import {Trace} from './src/trace.ts'
const input = JSON.parse(readFileSync(0, 'utf8'))
const s = blank()
"""


def observe(body, data=None):
    """Run a fixed test fixture; pass test data separately from JavaScript source."""
    script = IMPORTS + "\nfunction probe() {\n" + body + "\n}\nconsole.log(JSON.stringify(probe()))"
    result = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        cwd=ROOT,
        input=json.dumps(data),
        capture_output=True,
        encoding="utf-8",
        timeout=30,
    )
    if result.returncode:
        raise AssertionError(result.stderr)
    return json.loads(result.stdout)


def folded_sum(data):
    if len(data) % 2:
        data += b"\0"
    total = sum(word for word, in struct.iter_unpack("!H", data))
    while total > 65535:
        total = (total >> 16) + (total & 65535)
    return total


class PacketTests(unittest.TestCase):
    def test_tagged_ipv6_fields_and_transport_checksums(self):
        cases = {"Voice": (17, 220), "Video": (17, 1366), "DNS": (17, 77),
                 "BGP": (6, 79), "TCP": (6, 1500), "UDP": (17, 513), "ICMP": (58, 85)}
        frames = observe("""
            return Object.entries(input).map(([kind, [, size]]) => {
              const p = {...template(kind), src:'2001:db8:1::10', dst:'2001:db8:2::20',
                         size, vlan:123, pcp:5, dscp:46, ecn:2}
              return Buffer.from(encode(p, 7, 11)).toString('hex')
            })
        """, cases)
        self.assertEqual(len(frames), len(cases))
        for (kind, (proto, size)), raw in zip(cases.items(), frames):
            with self.subTest(kind=kind):
                frame = bytes.fromhex(raw)
                self.assertEqual(struct.unpack_from("!HHH", frame, 12), (0x8100, 5 << 13 | 123, 0x86DD))
                ip = frame[18:]
                self.assertEqual(len(ip), size)
                self.assertEqual(struct.unpack_from("!IHBB", ip), (0x6BA00000, size - 40, proto, 64))
                self.assertEqual(str(ipaddress.IPv6Address(ip[8:24])), "2001:db8:1::10")
                self.assertEqual(str(ipaddress.IPv6Address(ip[24:40])), "2001:db8:2::20")
                pseudo = ip[8:40] + struct.pack("!II", size - 40, proto)
                self.assertEqual(folded_sum(pseudo + ip[40:]), 65535)
                if kind == "ICMP":
                    self.assertEqual(struct.unpack_from("!BB", ip, 40), (128, 0))

    def test_tcp_sequence_rtp_frame_boundary_and_voice_clock(self):
        data = observe("""
            return input.map(([kind,n]) => Buffer.from(encode(template(kind),n,1)).toString('hex'))
        """, [["TCP", 2], ["Voice", 2], ["Video", 29], ["Video", 30]])
        tcp, voice, last, first = map(bytes.fromhex, data)
        self.assertEqual(struct.unpack_from("!I", tcp, 38)[0], 1 + 2 * 1460)
        self.assertEqual(struct.unpack_from("!BBHI", voice, 42), (128, 0, 2, 320))
        self.assertEqual(struct.unpack_from("!BBHI", last, 42), (128, 240, 29, 0))
        self.assertEqual(struct.unpack_from("!BBHI", first, 42), (128, 112, 30, 3600))
        for row, line in enumerate(range(116, 120)):
            self.assertEqual(struct.unpack_from("!HHH", last, 56 + 6 * row),
                             (320, line, 0x8000 if row < 3 else 0))

    def test_wire_minimum_and_serialization(self):
        result = observe("""
            const p = {...template('UDP'), size:28}
            s.flows[0].members[0].override=p
            s.flows[0].duration=.001
            return [wireBytes(p),wireBytes({...p,vlan:1}),wireBytes(template('TCP')),
                    [...simulate(s)].find(e=>e.stage==='Receive').t]
        """)
        # 64 B minimum Ethernet frame + 8 B preamble + 12 B gap.
        # The receiver sees the last bit before the interframe gap.
        self.assertEqual(result, [84, 84, 1538, 2_000_000 + 72 * 8 * (10 + 100)])

    def test_ipv6_multicast_uses_first_octet_not_text_prefix(self):
        addresses = ["ff::1", "ff0::2", "ff00::1", "ff02::1", "2001:db8::ff"]
        actual = observe("""
            s.flows[0].duration=.001
            return input.map(dst=>{
              s.flows[0].members[0].override={...template('ICMP'),src:'2001:db8::10',dst}
              return [...simulate(s)].find(e=>e.stage==='Drop'||e.stage==='Receive').label
            })
        """, addresses)
        expected = ["No route" if ipaddress.ip_address(a).is_multicast else "Delivered" for a in addresses]
        self.assertEqual(actual, expected)


class PolicyTests(unittest.TestCase):
    def test_every_classifier_has_positive_and_negative_examples(self):
        cases = {
            "DSCP": ("8,32-47", "0-45"), "Precedence": ("5", "6"), "PCP": ("4", "0"),
            "Priority": ("5", "4"), "Protocol": ("tcp", "UDP"),
            "Src IP": ("192.0.2.0/24", "198.51.100.0/24"),
            "Dst IP": ("198.51.100.10", "198.51.100.11"),
            "Src MAC": ("02:00:00:00:01:01", "02:00:00:00:01:02"),
            "Dst MAC": ("02:00:00:00:02:01", "02:00:00:00:02:02"),
            "Src port": ("50003", "50000"), "Dst port": ("440-443", "444-450"),
            "TCP flags": ("16", "2"), "VLAN": ("20", "10"), "EtherType": ("2048", "34525"),
            "ICMP type": ("8", "0"), "ICMP code": ("0", "1"), "Ingress": ("in0", "in0.20"),
            "Logical interface": ("in0.20", "in0.10"), "Fragmented": ("no", "yes"),
        }
        result = observe("""
            return Object.entries(input).map(([field,values])=>{
              const p={...template(field.startsWith('ICMP')?'ICMP':'TCP'),vlan:20,pcp:4,dscp:46}
              return values.map(value=>{
                s.classes[0].conditions=[{field,value}]
                return classify(s,p).i
              })
            })
        """, cases)
        for index, field in enumerate(cases):
            with self.subTest(field=field):
                self.assertEqual(result[index], [0, 1])

    def test_exact_meter_refill_after_fractional_arrivals(self):
        # 8,000 bps = 100 bytes per 100 ms. Denied arrivals must not destroy fractional credit.
        actual = observe("""
            return ['srTCM','trTCM'].map(type=>{
              const meter=makeMeter({...s.policer,type,rate:.008,peak:.016,burst:100,extra:100})
              meter(0,100)
              for(let n=1;n<1000;n++) meter(n*100000,200)
              return meter(100000000,100).color
            })
        """)
        self.assertEqual(actual, [0, 0])

    def test_shaper_credit_bound_and_no_drift(self):
        times = observe("""
            s.qos=true
            s.shaper={enabled:true,rate:0.003,burst:201}
            s.flows[0].duration=.2
            return [...simulate(s)].filter(e=>e.stage==='Transmit').map(e=>e.t)
        """)
        self.assertEqual(len(times), 10)
        # Leave 1 byte of headroom: a full bucket must discard excess refill.
        for i, t in enumerate(times[1:], 1):
            self.assertEqual(t - times[0], ((200 * i - 1) * 8_000_000 + 2) // 3)

    def test_red_idle_decay_survives_rejected_arrivals(self):
        samples = observe("""
            const q={...queue(0),aqm:'RED',alpha:.5}
            const a=makeAQM(q,12),p=template('TCP')
            for(let n=1;n<=4;n++) a.admit(n,64,p,0,()=>0)
            a.empty(100)
            return Array.from({length:10},(_,i)=>a.admit(100+(i+1)*100000,0,p,0,()=>.99))
        """)
        # A 1,500-byte period is 1 ms at 12 Mbps. The empty queue should recover.
        self.assertEqual(samples[8]["drop"], "RED forced")
        self.assertEqual(samples[9]["avg"], 30)
        self.assertEqual(samples[9]["drop"], "")

    def test_red_probability_boundary_and_ecn(self):
        rows = observe("""
            return input.map(([depth,ecn,draw])=>{
              const q={...queue(0),aqm:'RED',alpha:1,ecn:true}
              q.curves[0]={min:10,max:30,prob:50}
              const p={...template('UDP'),ecn}
              const {drop}=makeAQM(q,10).admit(1,depth,p,0,()=>draw)
              return [drop,p.ecn]
            })
        """, [[10, 0, 0], [20, 0, .25], [20, 0, .249], [20, 1, .249],
              [20, 2, .249], [20, 3, .249], [30, 2, 0], [64, 2, 0]])
        self.assertEqual(rows, [["", 0], ["", 0], ["RED early", 0], ["", 3], ["", 3],
                                ["", 3], ["RED forced", 2], ["Tail drop", 2]])

    def test_scheduler_skips_ineligible_heads_and_discards_unused_slots(self):
        result = observe("""
            return ['SP','RR','WRR','DRR'].map(type=>{
              const choose=scheduler(type,[{...queue(0),weight:4},queue(1)])
              return [[true,false],[true,true],[false,true]].map((eligible,n)=>
                choose([300,900],eligible,[n===0,false]).i)
            })
        """)
        self.assertEqual(result, [[0, 0, 1], [0, 1, 1], [0, 1, 1], [0, 1, 1]])


class ScenarioTests(unittest.TestCase):
    def test_peak_load_and_independent_clocks(self):
        result = observe("""
            s.flows=[newFlow(0,[0,2]),newFlow(1,[3])]
            s.flows[0].duration=60
            const playlist=preview(s)
            s.mode='Simultaneous';s.flows[1].start=59
            const overlapping=preview(s)
            s.flows[1].start=60
            return [playlist,overlapping,preview(s)]
        """)
        self.assertEqual([p["count"] for p in result], [8002, 8002, 8002])
        self.assertEqual([p["seconds"] for p in result], [65, 64, 65])
        self.assertAlmostEqual(result[1]["mbps"], 12.08 + 59 * 8 / 30 / 1e6)
        self.assertEqual(result[0]["mbps"], result[2]["mbps"])

    def test_invalid_scenarios_are_rejected_before_simulation(self):
        cases = {
            "version": "s.version=2", "unknown": "s.unsupported=true", "disabled": "s.flows[0].enabled=false",
            "empty": "s.flows[0].members=[]", "reference": "m.ref=5", "MTU": "p.size=1501",
            "addresses": "p.dst='2001:db8::1'", "period": "p.pps=0", "duration": "s.flows[0].duration=0",
            "BGP": "Object.assign(p,template('BGP'),{pps:2})", "fixed length": "Object.assign(p,template('DNS'),{size:512})",
            "DSCP": "p.dscp=64", "tag": "p.vlan=4095", "map": "s.map.DSCP[0]=2",
            "default": "s.classes[1].enabled=false", "queue": "s.classes[0].queue=3",
            "bad range": "s.classes[0].conditions[0].value='46-1'", "conflict": "Object.assign(s.classes[0],{mark:2,precedence:1})",
            "meter": "s.policer.type='trTCM';s.policer.peak=1", "burst": "s.shaper.enabled=true;s.shaper.burst=1",
            "threshold": "s.queues[0].aqm='RED';s.queues[0].limit=30", "weight": "s.queues[0].weight=0",
            "capacity": "p.pps=4001", "seed": "s.seed=-1",
        }
        mutations = ",\n".join(f"(s,m,p)=>{{{statement}}}" for statement in cases.values())
        errors = observe("""
            return [""" + mutations + """].map(mutate=>{
              const s=blank(),m=s.flows[0].members[0],p=template('UDP')
              s.qos=true;m.override=p
              mutate(s,m,p)
              try { validate(s);return null } catch(error){return error.message}
            })
        """)
        for index, name in enumerate(cases):
            with self.subTest(case=name):
                self.assertTrue(errors[index], "invalid input was accepted")
