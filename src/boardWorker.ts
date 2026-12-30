import { cryptoRng } from './board.ts'
import { mulberry32 } from './bots.ts'
import { findFairBoard, type TestedBoard } from './fairBoards.ts'

export type WorkerReply = { progress: number } | { result: TestedBoard }

self.onmessage = (e: MessageEvent<{ seats: number }>) => {
  // A fast generator for the test games, started from a secure random number so every board is new.
  const rng = mulberry32(Math.floor(cryptoRng() * 2 ** 32))
  const reply = (r: WorkerReply) => self.postMessage(r)
  reply({ result: findFairBoard(e.data.seats, rng, (progress) => reply({ progress })) })
}
