import ipaddr from 'ipaddr.js'
import { ipSize, tcp, v6, type Packet } from './model.ts'

export const outMac = '02:00:00:00:02:02'
export const sinkMac = '02:00:00:00:03:01'

export function checksum(bytes: Uint8Array, sum = 0) {
  for (let i = 0; i < bytes.length; i += 2) sum += (bytes[i] << 8) + (bytes[i + 1] ?? 0)
  while (sum > 65535) sum = (sum & 65535) + (sum >>> 16)
  return ~sum & 65535
}

// The trace keeps the recipe; the inspector can reconstruct any frame without storing payload copies.
export function encode(p: Packet, n: number, stream: number) {
  const eth = p.vlan ? 18 : 14,
    ip = ipSize(p),
    length = p.size - ip
  const frame = new Uint8Array(eth + p.size),
    b = new DataView(frame.buffer)
  const address = (mac: string) => mac.split(':').map((s) => parseInt(s, 16))
  frame.set(address(p.dstMac))
  frame.set(address(p.srcMac), 6)
  if (p.vlan) {
    b.setUint16(12, 0x8100)
    b.setUint16(14, (p.pcp << 13) | p.vlan)
  }
  b.setUint16(eth - 2, v6(p) ? 0x86dd : 0x800)
  const type = tcp(p) ? 6 : p.kind === 'ICMP' ? (v6(p) ? 58 : 1) : 17
  const traffic = (p.dscp << 2) | p.ecn
  const addresses = [...ipaddr.parse(p.src).toByteArray(), ...ipaddr.parse(p.dst).toByteArray()]
  frame.set(addresses, eth + ip - addresses.length)
  if (v6(p)) {
    b.setUint32(eth, 0x60000000 | (traffic << 20))
    b.setUint16(eth + 4, length)
    b.setUint8(eth + 6, type)
    b.setUint8(eth + 7, p.ttl)
  } else {
    b.setUint8(eth, 0x45)
    b.setUint8(eth + 1, traffic)
    b.setUint16(eth + 2, p.size)
    b.setUint16(eth + 4, n)
    b.setUint16(eth + 6, 0x4000)
    b.setUint8(eth + 8, p.ttl)
    b.setUint8(eth + 9, type)
    b.setUint16(eth + 10, checksum(frame.subarray(eth, eth + ip)))
  }
  const t = eth + ip,
    data = t + (tcp(p) ? 20 : 8)
  if (p.kind === 'ICMP') {
    b.setUint8(t, v6(p) ? 128 : 8)
    b.setUint16(t + 4, stream)
    b.setUint16(t + 6, n)
  } else {
    b.setUint16(t, p.sport)
    b.setUint16(t + 2, p.dport)
    if (tcp(p)) {
      b.setUint32(t + 4, 1 + n * (length - 20))
      b.setUint32(t + 8, p.flags & 16 ? 1 : 0)
      b.setUint8(t + 12, 0x50)
      b.setUint8(t + 13, p.flags)
      b.setUint16(t + 14, 65535)
    } else b.setUint16(t + 4, length)
  }
  if (p.kind === 'BGP') {
    frame.fill(255, data, data + 16)
    b.setUint16(data + 16, 19)
    b.setUint8(data + 18, 4)
  } else if (p.kind === 'DNS') {
    b.setUint16(data, n + 1)
    b.setUint16(data + 2, 256)
    b.setUint16(data + 4, 1)
    frame.set([7, 101, 120, 97, 109, 112, 108, 101, 3, 99, 111, 109, 0, 0, 1, 0, 1], data + 12)
  } else if (p.kind === 'Voice' || p.kind === 'Video') {
    const voice = p.kind === 'Voice'
    b.setUint8(data, 128)
    b.setUint8(data + 1, voice ? 0 : 112 + (n % 30 === 29 ? 128 : 0))
    b.setUint16(data + 2, n)
    b.setUint32(data + 4, voice ? n * 160 : Math.floor(n / 30) * 3600)
    b.setUint32(data + 8, stream)
    if (voice) frame.fill(255, data + 12)
    else {
      b.setUint16(data + 12, n >>> 16)
      for (let i = 0; i < 4; i++) {
        const row = data + 14 + i * 6
        b.setUint16(row, 320)
        b.setUint16(row + 2, (n % 30) * 4 + i)
        b.setUint16(row + 4, i < 3 ? 32768 : 0)
      }
      frame.fill(128, data + 38)
    }
  }
  const pseudo = type === 1 ? 0 : (~checksum(new Uint8Array(addresses)) & 65535) + length + type
  const check = checksum(frame.subarray(t), pseudo)
  b.setUint16(t + (type === 6 ? 16 : type === 17 ? 6 : 2), type === 17 && !check ? 65535 : check)
  return frame
}
