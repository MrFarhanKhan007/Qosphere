import type { Request, Response } from './runner'

// Own a single batch stream. Cancelled jobs must never update a replacement run.
export function startSimulation(
  request: Exclude<Request, 'more'>,
  receive: (batch: Response) => void,
  fail: (message: string) => void,
) {
  const worker = new Worker(new URL('./runner.ts', import.meta.url), { type: 'module' })
  function cancel() {
    worker.onmessage = null
    worker.onerror = null
    worker.onmessageerror = null
    worker.terminate()
  }
  function failed(message: string) {
    cancel()
    fail(message)
  }
  worker.onerror = (event) => failed(event.message || 'Simulation worker failed to load.')
  worker.onmessageerror = () => failed('Could not read the simulation results.')
  worker.onmessage = ({ data }: MessageEvent<Response>) => {
    if (data.error) return failed(data.error)
    if (data.done || data.limited) cancel()
    receive(data)
    if (!data.done && !data.limited) worker.postMessage('more')
  }
  worker.postMessage(request)
  return cancel
}
