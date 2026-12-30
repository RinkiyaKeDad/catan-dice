import { useCallback, useEffect, useRef, useState } from 'react'
// Inlined so making boards also works offline.
import BoardWorker from './boardWorker?worker&inline'
import type { WorkerReply } from './boardWorker'
import type { TestedBoard } from './fairBoards'

const STORAGE_KEY = 'catan-dice:boards'
const VERSIONS = 3

function load(): TestedBoard[] {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

/** Makes boards in the background, one worker per version, and remembers the latest set on this device. */
export function useFairBoards() {
  const [boards, setBoards] = useState(load)
  const [progress, setProgress] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const workers = useRef<Worker[]>([])

  const stop = useCallback(() => {
    workers.current.forEach((w) => w.terminate())
    workers.current = []
  }, [])
  useEffect(() => stop, [stop])

  const make = useCallback(
    (seats: number) => {
      stop()
      setProgress(0)
      setFailed(false)
      const done = Array<number>(VERSIONS).fill(0)
      const results: TestedBoard[] = []
      const fail = () => {
        stop()
        setProgress(null)
        setFailed(true)
      }
      try {
        workers.current = done.map((_, i) => {
          const w = new BoardWorker()
          w.onerror = fail
          w.onmessage = (e: MessageEvent<WorkerReply>) => {
            if ('progress' in e.data) {
              done[i] = e.data.progress
              setProgress(done.reduce((s, x) => s + x, 0) / VERSIONS)
              return
            }
            results.push(e.data.result)
            if (results.length < VERSIONS) return
            stop()
            setBoards(results)
            setProgress(null)
            try {
              localStorage.setItem(STORAGE_KEY, JSON.stringify(results))
            } catch {
              // Storage can be unavailable (private mode); the boards still show.
            }
          }
          w.postMessage({ seats })
          return w
        })
      } catch {
        fail()
      }
    },
    [stop],
  )

  return { boards, progress, failed, make }
}
