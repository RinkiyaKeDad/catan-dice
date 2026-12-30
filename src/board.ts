import { ways } from './game.ts'

export const RESOURCES = ['brick', 'lumber', 'wool', 'grain', 'ore'] as const
export type Resource = (typeof RESOURCES)[number]
export type Tile = { resource: Resource | 'desert'; number: number | null }
export type Harbour = Resource | 'any'
/** Tiles run left to right, top to bottom. Harbours follow HARBOUR_SPOTS. */
export type Board = { tiles: Tile[]; harbours: Harbour[] }
export type Rng = () => number

// ---------- What comes in the box ----------

export const TILE_COUNTS = { brick: 3, lumber: 4, wool: 4, grain: 4, ore: 3 } as const
const RESOURCE_BAG = RESOURCES.flatMap((r) => Array<Resource>(TILE_COUNTS[r]).fill(r))
const NUMBER_BAG = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12]
const HARBOUR_BAG: Harbour[] = [...RESOURCES, 'any', 'any', 'any', 'any']

export const pips = (t: Tile) => (t.number === null ? 0 : ways(t.number))

// ---------- Island geometry (hexes with a point at the top, side length 1) ----------

export type Point = { x: number; y: number }
export type Corner = Point & { tiles: number[]; corners: number[]; edges: number[]; harbour: number }

export const HEXES: Point[] = [3, 4, 5, 4, 3].flatMap((len, row) =>
  Array.from({ length: len }, (_, i) => ({ x: (i - (len - 1) / 2) * Math.sqrt(3), y: (row - 2) * 1.5 })),
)

/** Every place a settlement can go: 54 of them. */
export const CORNERS: Corner[] = []
/** Every place a road can go, as a pair of corners: 72 of them. */
export const EDGES: [number, number][] = []
/** Corners of each hex, clockwise from the top. */
export const HEX_CORNERS: number[][] = HEXES.map((h, tile) =>
  Array.from({ length: 6 }, (_, i) => {
    const angle = ((i * 60 - 90) * Math.PI) / 180
    const x = h.x + Math.cos(angle)
    const y = h.y + Math.sin(angle)
    let id = CORNERS.findIndex((c) => Math.hypot(c.x - x, c.y - y) < 0.01)
    if (id < 0) id = CORNERS.push({ x, y, tiles: [], corners: [], edges: [], harbour: -1 }) - 1
    CORNERS[id].tiles.push(tile)
    return id
  }),
)
for (const ring of HEX_CORNERS) {
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % 6]
    if (CORNERS[a].corners.includes(b)) return
    const edge = EDGES.push([a, b]) - 1
    CORNERS[a].corners.push(b)
    CORNERS[b].corners.push(a)
    CORNERS[a].edges.push(edge)
    CORNERS[b].edges.push(edge)
  })
}

/** Pairs of tiles that share an edge. */
export const NEIGHBOURS: [number, number][] = HEXES.flatMap((a, i) =>
  HEXES.flatMap((b, j) => (j > i && Math.hypot(a.x - b.x, a.y - b.y) < 1.8 ? [[i, j] as [number, number]] : [])),
)

/** The nine harbour spots on the standard frame, clockwise from top left: [tile, side], side 0 = north-east. */
export const HARBOUR_SPOTS: { tile: number; corners: [number, number] }[] = (
  [[0, 5], [1, 0], [6, 0], [11, 1], [15, 2], [17, 2], [16, 3], [12, 4], [3, 4]] as const
).map(([tile, side]) => ({ tile, corners: [HEX_CORNERS[tile][side], HEX_CORNERS[tile][(side + 1) % 6]] }))
HARBOUR_SPOTS.forEach((h, i) => h.corners.forEach((c) => (CORNERS[c].harbour = i)))

// ---------- Making boards ----------

/** Uniform in [0, 1) from the crypto RNG. */
export const cryptoRng: Rng = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32

export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** Everything shuffled, no rules at all. */
export function randomBoard(rng: Rng): Board {
  const numbers = shuffle(NUMBER_BAG, rng)
  return {
    tiles: shuffle([...RESOURCE_BAG, 'desert' as const], rng).map((resource) => ({
      resource,
      number: resource === 'desert' ? null : numbers.pop()!,
    })),
    harbours: shuffle(HARBOUR_BAG, rng),
  }
}

// ---------- Judging boards ----------

/** What a pip of each resource, variety and harbours are worth when choosing a settlement spot. */
export type Worth = {
  resource: number[] // per pip, in RESOURCES order
  variety: number // for each different resource
  plenty: number // pips of one resource after which extra ones count half
  harbour: number // a 3:1 harbour
  special: number // a 2:1 harbour, per pip of its resource
}

const DRAFTS = 12

/**
 * Plays out the opening (1-2-3-4-4-3-2-1) with every seat taking the best spot left, and returns how strong
 * each seat's two settlements are compared with the average seat. Players misjudge each spot by up to 8%, and
 * the result is averaged over several openings, so a board can't look fair thanks to one lucky line of play.
 */
export function seatStrengths(board: Board, seats: number, worth: Worth, drafts = DRAFTS): number[] {
  const n = CORNERS.length
  // Pips of each resource at each corner, flattened to keep this fast on a phone.
  const income = new Float64Array(n * 5)
  board.tiles.forEach((t, i) => {
    if (t.resource === 'desert') return
    const r = RESOURCES.indexOf(t.resource)
    for (const c of HEX_CORNERS[i]) income[c * 5 + r] += pips(t)
  })
  const harbourAt = CORNERS.map((c) => (c.harbour < 0 ? -1 : RESOURCES.indexOf(board.harbours[c.harbour] as Resource)))
  const value = (a: number, b: number) => {
    let v = 0
    for (let r = 0; r < 5; r++) {
      const p = income[a * 5 + r] + (b < 0 ? 0 : income[b * 5 + r])
      if (p === 0) continue
      const special = (CORNERS[a].harbour >= 0 && harbourAt[a] === r) || (b >= 0 && CORNERS[b].harbour >= 0 && harbourAt[b] === r)
      v += worth.variety + worth.resource[r] * (p > worth.plenty ? (p + worth.plenty) / 2 : p) + (special ? worth.special * p : 0)
    }
    const any = (c: number) => c >= 0 && CORNERS[c].harbour >= 0 && harbourAt[c] < 0
    return v + (any(a) || any(b) ? worth.harbour : 0)
  }

  const total = Array<number>(seats).fill(0)
  // A fixed sequence, so the same board always gets the same score.
  let noise = 1
  for (let d = 0; d < drafts; d++) {
    const taken = new Uint8Array(n)
    const first = Array<number>(seats).fill(-1)
    for (let turn = 0; turn < seats * 2; turn++) {
      const seat = turn < seats ? turn : seats * 2 - 1 - turn
      let best = -1
      let bestValue = -1
      let bestTrue = 0
      for (let c = 0; c < n; c++) {
        if (taken[c]) continue
        noise = (noise * 48271) % 2147483647
        const v = value(c, first[seat])
        const seen = v * (0.92 + (0.16 * noise) / 2147483647)
        if (seen > bestValue) {
          bestValue = seen
          bestTrue = v
          best = c
        }
      }
      taken[best] = 1
      for (const c of CORNERS[best].corners) taken[c] = 1
      if (turn < seats) first[seat] = best
      else total[seat] += bestTrue
    }
  }
  const average = total.reduce((s, v) => s + v, 0) / seats
  return total.map((v) => v / average - 1)
}

/** Fitted to the results of 450,000 bot games on 900 random boards. See docs/fair-boards.md. */
export const WORTH: Worth = { resource: [0.9, 1, 0.6, 1.2, 1.4], variety: 2, plenty: 6, harbour: 1.4, special: 0.2 }

/** Total pips on each resource's tiles, in RESOURCES order. */
export const resourcePips = (b: Board) =>
  RESOURCES.map((r) => b.tiles.reduce((s, t) => s + (t.resource === r ? pips(t) : 0), 0))

/** The 58 pips can't split evenly over 18 tiles. These ranges keep every resource within a pip of its share. */
const inShare = (r: Resource, total: number) =>
  TILE_COUNTS[r] === 4 ? total >= 12 && total <= 14 : total >= 9 && total <= 11

/** How many of the table rules a board breaks. */
export function brokenRules(b: Board): number {
  let broken = 0
  let twins = 0
  for (const [i, j] of NEIGHBOURS) {
    const a = b.tiles[i]
    const c = b.tiles[j]
    if (a.resource === c.resource) twins++
    if (a.number === null || c.number === null) continue
    if (pips(a) === 5 && pips(c) === 5) broken++ // 6s and 8s apart (the official rule)
    else if (pips(a) === 1 && pips(c) === 1) broken++ // 2 and 12 apart
    else if (a.number === c.number) broken++ // equal numbers apart
  }
  broken += Math.max(0, twins - 2) // at most two pairs of matching neighbours
  resourcePips(b).forEach((total, i) => {
    if (!inShare(RESOURCES[i], total)) broken++
  })
  return broken
}

/** A random board that follows the table rules: shuffle, then swap tiles or numbers until nothing is broken. */
export function tidyBoard(rng: Rng): Board {
  for (;;) {
    const b = randomBoard(rng)
    let broken = brokenRules(b)
    for (let i = 0; i < 2000 && broken; i++) {
      const x = b.tiles[Math.floor(rng() * 19)]
      const y = b.tiles[Math.floor(rng() * 19)]
      const field = rng() < 0.5 ? 'resource' : 'number'
      // The desert keeps its place: it was already shuffled, and it can't hold a number.
      if (x.number === null || y.number === null) continue
      const swap = () => ([x[field], y[field]] = [y[field], x[field]] as [never, never])
      swap()
      const now = brokenRules(b)
      if (now <= broken) broken = now
      else swap()
    }
    if (!broken) return b
  }
}

/** How uneven a set of per-seat numbers is: the typical distance from `target`. */
export const spread = (xs: number[], target: number) =>
  Math.sqrt(xs.reduce((s, x) => s + (x - target) ** 2, 0) / xs.length)
