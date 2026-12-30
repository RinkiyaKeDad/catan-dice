// Compares ways of setting up a Catan board by how evenly each seat wins on them.
// Usage: npm run test:boards [-- <players> <boards per method> <games per board> <seed>]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { availableParallelism } from 'node:os'
import { NEIGHBOURS, pips, randomBoard, tidyBoard, type Board, type Rng } from '../src/board.ts'
import { CASUAL, SHARP, mulberry32, playGame, type Style } from '../src/bots.ts'
import { draftBoards, findFairBoard } from '../src/fairBoards.ts'

const SEATS = Number(process.argv[2] ?? 4)
const BOARDS = Number(process.argv[3] ?? 40)
const GAMES = Number(process.argv[4] ?? 500)
const SEED = Number(process.argv[5] ?? 1)

const redsApart = (b: Board) => NEIGHBOURS.every(([i, j]) => pips(b.tiles[i]) < 5 || pips(b.tiles[j]) < 5)
const official = (rng: Rng) => {
  for (;;) {
    const b = randomBoard(rng)
    if (redsApart(b)) return b
  }
}
const METHODS: Record<string, (rng: Rng) => Board> = {
  'Pure shuffle': randomBoard,
  'Shuffle, 6s and 8s apart': official,
  'Table rules': tidyBoard,
  'Table rules + even openings': (rng) => draftBoards(SEATS, rng, 1)[0],
  'Table rules + openings + test games': (rng) => findFairBoard(SEATS, rng).board,
}
// The generator uses the first two styles to choose boards. It never sees the last two.
const JUDGES: Record<string, Style> = {
  'sharp bots': SHARP,
  'casual bots': CASUAL,
  'ore and grain fans (new to the generator)': { opening: [0.6, 0.6, 1, 1.4, 1.5], slip: 0.1 },
  'road builders (new to the generator)': { opening: [1.4, 1.4, 0.9, 1.1, 0.5], slip: 0.1 },
}

type Job = { method: string; seed: number }
type Result = { method: string; wins: Record<string, number[]> }

if (!isMainThread) {
  const { jobs } = workerData as { jobs: Job[] }
  for (const { method, seed } of jobs) {
    const board = METHODS[method](mulberry32(seed))
    const wins: Result['wins'] = {}
    for (const [judge, style] of Object.entries(JUDGES)) {
      const rng = mulberry32(seed + 7_000_000) // fresh dice: none of the games used to pick the board
      wins[judge] = Array(SEATS).fill(0)
      for (let g = 0; g < GAMES; g++) {
        const { winner } = playGame(board, SEATS, rng, style)
        if (winner >= 0) wins[judge][winner]++
      }
    }
    parentPort!.postMessage({ method, wins } satisfies Result)
  }
} else {
  const names = Object.keys(METHODS)
  const jobs: Job[] = Array.from({ length: BOARDS }, (_, i) =>
    names.map((method, m) => ({ method, seed: SEED * 1_000_000 + i * 10 + m })),
  ).flat()
  const results: Result[] = []
  const threads = Math.max(1, availableParallelism())
  await Promise.all(
    Array.from({ length: threads }, (_, t) =>
      new Promise<void>((done, fail) => {
        new Worker(new URL(import.meta.url), {
          argv: process.argv.slice(2),
          workerData: { jobs: jobs.filter((_, i) => i % threads === t) },
        })
          .on('message', (r: Result) => results.push(r))
          .on('error', fail)
          .on('exit', () => done())
      }),
    ),
  )

  const even = 1 / SEATS
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length
  /** Squared distance of the true win rates from even, with the luck of a finite sample subtracted. */
  const unfairness = (wins: number[]) => {
    const n = wins.reduce((s, w) => s + w, 0)
    return mean(wins.map((w) => (w / n - even) ** 2 - ((w / n) * (1 - w / n)) / (n - 1)))
  }
  const root = (x: number) => Math.sqrt(Math.max(0, x))
  const pct = (x: number) => `${(x * 100).toFixed(1)}%`

  console.log(`${SEATS} players, ${BOARDS} boards per method, ${GAMES} games per board and judge\n`)
  for (const judge of Object.keys(JUDGES)) {
    console.log(`Judged by ${judge}`)
    console.log(`${'Method'.padEnd(36)} Typical gap  (95% range)      Lopsided  Average wins by seat`)
    for (const method of names) {
      const rows = results.filter((r) => r.method === method).map((r) => r.wins[judge])
      const scores = rows.map(unfairness)
      const rng = mulberry32(5)
      const boot = Array.from({ length: 2000 }, () => root(mean(scores.map(() => scores[Math.floor(rng() * scores.length)])))).sort((a, b) => a - b)
      const share = (w: number[]) => w.map((x) => x / w.reduce((s, y) => s + y, 0))
      const lopsided = mean(rows.map((w) => (Math.max(...share(w)) > even * 1.4 ? 1 : 0)))
      const seats = Array.from({ length: SEATS }, (_, s) => pct(mean(rows.map((w) => share(w)[s]))))
      console.log(
        `${method.padEnd(36)} ${pct(root(mean(scores))).padStart(11)}  (${pct(boot[50])} to ${pct(boot[1949])})`.padEnd(68) +
          `${pct(lopsided).padStart(6)}  ${seats.join(' ')}`,
      )
    }
    console.log()
  }
  console.log('Typical gap: how far a seat’s win rate usually is from even (root mean square, sampling luck removed).')
  console.log('Lopsided: boards where one seat wins at least 1.4 times its even share.')
}
