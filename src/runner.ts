import { simulate, type Decision } from './engine.ts'
import { capacity, type Scenario } from './model.ts'
import type { Cutoff } from './trace.ts'

export type Request = { scenario: Scenario; stop?: Cutoff } | 'more'
export type Response = { events: Decision[]; done: boolean; limited: boolean; error?: string }
let stream: Generator<Decision>,
  count = 0
self.onmessage = ({ data }: MessageEvent<Request>) => {
  const events: Decision[] = []
  try {
    if (data !== 'more') {
      count = 0
      stream = simulate(data.scenario, data.stop?.at, data.stop?.count)
    }
    let done = false,
      limited = false
    // Show the first packet without waiting for a full background batch.
    const batchSize = data === 'more' ? 3000 : 32
    while (events.length < batchSize) {
      const next = stream.next()
      if (next.done) {
        done = true
        break
      }
      if (next.value.source && ++count > capacity) {
        limited = true
        break
      }
      events.push(next.value)
    }
    self.postMessage({ events, done, limited } satisfies Response)
  } catch (e) {
    self.postMessage({
      events: [],
      done: true,
      limited: false,
      error: e instanceof Error ? e.message : String(e),
    } satisfies Response)
  }
}
