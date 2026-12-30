import { WORTH, seatStrengths, spread, tidyBoard, type Board, type Rng } from './board.ts'
import { CASUAL, SHARP, playGame } from './bots.ts'

/** A board with the test games each seat won on it. */
export type TestedBoard = { board: Board; seats: number; wins: number[] }

const TIDY = 100 // boards that follow the table rules
// Test games are played per style, because a board can be even for sharp players and lopsided for casual ones.
const STYLES = [SHARP, CASUAL]
const ROUNDS = [
  { boards: 16, games: 60 },
  { boards: 5, games: 200 },
]
const FINAL_GAMES = 250
const TOTAL = STYLES.length * (ROUNDS.reduce((s, r) => s + r.boards * r.games, 0) + FINAL_GAMES)

/** Keeps the boards with the most even openings, judged by the quick opening model. */
export function draftBoards(seats: number, rng: Rng, keep: number, from = TIDY): Board[] {
  return Array.from({ length: from }, () => tidyBoard(rng))
    .map((board) => ({ board, gap: spread(seatStrengths(board, seats, WORTH, 4), 0) }))
    .sort((a, b) => a.gap - b.gap)
    .slice(0, keep)
    .map((x) => x.board)
}

/**
 * Finds one fair board: many candidates go in, bots play full games on the best of them, and the board where
 * every seat wins equally often comes out. The reported wins come from fresh games that played no part in
 * choosing the board; otherwise it would look fairer than it is.
 */
export function findFairBoard(seats: number, rng: Rng, onProgress: (done: number) => void = () => {}): TestedBoard {
  let played = 0
  const noWins = () => STYLES.map(() => Array<number>(seats).fill(0))
  const play = (board: Board, wins: number[][], games: number) => {
    STYLES.forEach((style, s) => {
      for (let i = 0; i < games; i++) {
        const { winner } = playGame(board, seats, rng, style)
        if (winner >= 0) wins[s][winner]++
        if (++played % 50 === 0) onProgress(played / TOTAL)
      }
    })
  }
  const unfairness = (wins: number[][]) =>
    wins.reduce((sum, w) => {
      const games = w.reduce((s, x) => s + x, 0)
      return sum + spread(w.map((x) => x / games), 1 / seats) ** 2
    }, 0)

  let field = draftBoards(seats, rng, ROUNDS[0].boards).map((board) => ({ board, wins: noWins() }))
  ROUNDS.forEach(({ games }, i) => {
    for (const f of field) play(f.board, f.wins, games)
    field = field.sort((a, b) => unfairness(a.wins) - unfairness(b.wins)).slice(0, ROUNDS[i + 1]?.boards ?? 1)
  })

  const wins = noWins()
  play(field[0].board, wins, FINAL_GAMES)
  return { board: field[0].board, seats, wins: wins[0].map((_, seat) => wins[0][seat] + wins[1][seat]) }
}
