import { simulate, type Decision } from './engine.ts'
import { capacity, type Scenario } from './model.ts'

export type Request = { scenario: Scenario; stop?: number } | 'more'
export type Response = { events: Decision[]; done: boolean; limited: boolean; error?: string }
let stream: Generator<Decision>,
  count = 0
self.onmessage = ({ data }: MessageEvent<Request>) => {
  const events: Decision[] = []
  try {
    if (data !== 'more') {
      count = 0
      stream = simulate(data.scenario, data.stop)
    }
    let done = false,
      limited = false
    while (events.length < 3000) {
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
