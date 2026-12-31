export const READS_TIMEOUT_MS = 1000

const running = new Set<Promise<unknown>>()
let closed = false

export function throughReadGate<T>(read: () => Promise<T>): Promise<T> {
  if (closed) return new Promise<T>(() => {})
  const result = read()
  const finished = () => running.delete(result)
  running.add(result)
  result.then(finished, finished)
  return result
}

export async function closeReadGate() {
  closed = true
  await Promise.race([
    Promise.allSettled(running),
    new Promise<void>(resolve => window.setTimeout(resolve, READS_TIMEOUT_MS)),
  ])
}

export function resetReadGateForTesting() {
  running.clear()
  closed = false
}
