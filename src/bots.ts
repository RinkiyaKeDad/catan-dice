// A small Catan simulator: bots that place, build, trade, use harbours, move the robber and play
// development cards until someone has 10 points. It shares no scoring code with
// the opening model in board.ts, so each can be used to check the other.
//
// Bots judge everything by time: how many turns until I can afford this? Simplifications: no bank
// card limit, no hidden-card reading, and trades between players are only one card for one card.
import { CORNERS, EDGES, HEX_CORNERS, RESOURCES, type Board, type Rng } from './board.ts'
import { ways } from './game.ts'

// Costs, in RESOURCES order: brick, lumber, wool, grain, ore.
const ROAD = [1, 1, 0, 0, 0]
const SETTLEMENT = [1, 1, 1, 1, 0]
const CITY = [0, 0, 0, 2, 3]
const CARD = [0, 0, 1, 1, 1]
const R5 = [0, 1, 2, 3, 4]
const TILE_CORNERS = HEX_CORNERS.map((ring) => [...ring].sort((a, b) => a - b))
const KNIGHT = 0, POINT = 1, ROADS = 2, PLENTY = 3, MONOPOLY = 4
const DECK = [...Array(14).fill(KNIGHT), ...Array(5).fill(POINT), ROADS, ROADS, PLENTY, PLENTY, MONOPOLY, MONOPOLY]

type Player = {
  id: number
  hand: number[]
  rate: number[] // pips per resource
  ratio: number[] // bank trade ratio per resource
  settlements: number[]
  cities: number[]
  roads: number
  cards: number[]
  fresh: number[]
  knights: number
  hidden: number // point cards
  longest: number
  /** Remembered speedWith() per corner; cleared when the player's income changes. */
  worth: Float64Array
}

export function mulberry32(seed: number): Rng {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Turns to gather `cost` from `hand`, swapping spare income at the player's trade ratios. */
function eta(cost: number[], hand: number[] | null, rate: number[], ratio: number[]) {
  const swap = rate[0] / ratio[0] + rate[1] / ratio[1] + rate[2] / ratio[2] + rate[3] / ratio[3] + rate[4] / ratio[4]
  const total = rate[0] + rate[1] + rate[2] + rate[3] + rate[4]
  let worst = 0
  let missing = 0
  for (let r = 0; r < 5; r++) {
    const need = cost[r] - (hand ? hand[r] : 0)
    if (need <= 0) continue
    missing += need
    const time = need / (rate[r] + (swap - rate[r] / ratio[r]) * 0.6 + 0.05)
    if (time > worst) worst = time
  }
  return missing === 0 ? 0 : 36 * Math.max(worst, missing / (total + 0.05))
}

/**
 * How bots pick their opening spots. 'speed' weighs up how fast a spot can pay for things. A list instead adds
 * up dots, each worth that much per resource (in RESOURCES order), plus one per new resource. `slip` is how
 * far off each judgement can be.
 */
export type Style = { opening: 'speed' | number[]; slip: number }
export const SHARP: Style = { opening: 'speed', slip: 0.08 }
export const CASUAL: Style = { opening: [1, 1, 1, 1, 1], slip: 0.15 }

/** Plays one game and returns the winning seat, or -1 if nobody wins in 150 rounds. */
export function playGame(board: Board, seats: number, rng: Rng, style = SHARP): { winner: number; points: number[]; rounds: number } {
  const res = board.tiles.map((t) => (t.resource === 'desert' ? -1 : RESOURCES.indexOf(t.resource)))
  const pip = board.tiles.map((t) => (t.number ? ways(t.number) : 0))
  const byNumber: number[][] = Array.from({ length: 13 }, () => [])
  board.tiles.forEach((t, i) => t.number && byNumber[t.number].push(i))
  let robber = res.indexOf(-1)
  const owner = new Int8Array(CORNERS.length).fill(-1)
  const level = new Int8Array(CORNERS.length)
  const road = new Int8Array(EDGES.length).fill(-1)
  const deck = [...DECK]
  let armyOwner = -1
  let roadOwner = -1
  const ps: Player[] = Array.from({ length: seats }, (_, id) => ({
    id, hand: [0, 0, 0, 0, 0], rate: [0, 0, 0, 0, 0], ratio: [4, 4, 4, 4, 4], settlements: [], cities: [],
    roads: 0, cards: [], fresh: [], knights: 0, hidden: 0, longest: 0,
    worth: new Float64Array(CORNERS.length),
  }))
  const free = (c: number) => owner[c] < 0 && CORNERS[c].corners.every((n) => owner[n] < 0)
  const points = (p: Player) =>
    p.settlements.length + 2 * p.cities.length + p.hidden + (armyOwner === p.id ? 2 : 0) + (roadOwner === p.id ? 2 : 0)

  const addHarbour = (ratio: number[], c: number) => {
    if (CORNERS[c].harbour < 0) return
    const h = board.harbours[CORNERS[c].harbour]
    if (h === 'any') for (const r of R5) ratio[r] = Math.min(ratio[r], 3)
    else ratio[RESOURCES.indexOf(h)] = 2
  }
  const addIncome = (rate: number[], c: number) => {
    for (const t of CORNERS[c].tiles) if (res[t] >= 0) rate[res[t]] += pip[t]
  }
  const settle = (p: Player, c: number) => {
    owner[c] = p.id
    level[c] = 1
    p.settlements.push(c)
    addIncome(p.rate, c)
    addHarbour(p.ratio, c)
    p.worth.fill(0)
  }
  /** Speed at which a position can keep buying a typical mix of things. Higher is better. */
  const speed = (rate: number[], ratio: number[]) =>
    100 / (eta([2, 2, 0, 0, 0], null, rate, ratio) + eta(SETTLEMENT, null, rate, ratio) +
      eta(CITY, null, rate, ratio) + 0.7 * eta(CARD, null, rate, ratio))
  const speedWith = (p: Player, c: number) => {
    if (p.worth[c]) return p.worth[c]
    const rate = [...p.rate]
    const ratio = [...p.ratio]
    addIncome(rate, c)
    addHarbour(ratio, c)
    return (p.worth[c] = speed(rate, ratio))
  }

  const longestRoad = (p: Player) => {
    let best = 0
    const used = new Uint8Array(EDGES.length)
    const walk = (c: number, len: number) => {
      best = Math.max(best, len)
      if (len > 0 && owner[c] >= 0 && owner[c] !== p.id) return
      for (const e of CORNERS[c].edges) {
        if (road[e] !== p.id || used[e]) continue
        used[e] = 1
        walk(EDGES[e][0] === c ? EDGES[e][1] : EDGES[e][0], len + 1)
        used[e] = 0
      }
    }
    for (let e = 0; e < EDGES.length; e++) if (road[e] === p.id) { walk(EDGES[e][0], 0); walk(EDGES[e][1], 0) }
    return best
  }
  const updateLongest = (changed: Player[]) => {
    for (const p of changed) p.longest = longestRoad(p)
    const top = Math.max(...ps.map((p) => p.longest))
    if (roadOwner >= 0 && ps[roadOwner].longest === top && top >= 5) return
    const tied = ps.filter((p) => p.longest === top)
    roadOwner = top >= 5 && tied.length === 1 ? tied[0].id : -1
  }
  const layRoad = (p: Player, e: number) => {
    road[e] = p.id
    p.roads++
    if (p.roads >= 5) updateLongest([p])
  }

  /** Best place to expand to: the corner and the roads still needed to reach it. */
  const expansion = (p: Player): { corner: number; path: number[] } | null => {
    if (p.settlements.length >= 5) return null
    // Breadth-first from the player's network, remembering the road that led to each corner.
    const steps = new Int8Array(CORNERS.length).fill(-1)
    const via = new Int8Array(CORNERS.length).fill(-1)
    const queue: number[] = []
    const start = (c: number) => { if (steps[c] < 0) { steps[c] = 0; queue.push(c) } }
    for (const c of p.settlements) start(c)
    for (const c of p.cities) start(c)
    for (let e = 0; e < EDGES.length; e++) if (road[e] === p.id) { start(EDGES[e][0]); start(EDGES[e][1]) }
    let best = -1
    let bestValue = 0
    for (let i = 0; i < queue.length; i++) {
      const c = queue[i]
      if (p.roads + steps[c] <= 15 && free(c)) {
        const value = speedWith(p, c) / (1 + 0.35 * steps[c])
        if (value > bestValue) { bestValue = value; best = c }
      }
      if (steps[c] >= 3 || (owner[c] >= 0 && owner[c] !== p.id)) continue
      for (const e of CORNERS[c].edges) {
        const n = EDGES[e][0] === c ? EDGES[e][1] : EDGES[e][0]
        if (road[e] < 0 && steps[n] < 0) { steps[n] = steps[c] + 1; via[n] = e; queue.push(n) }
      }
    }
    if (best < 0) return null
    const path: number[] = []
    for (let c = best; via[c] >= 0; ) {
      const [a, b] = EDGES[via[c]]
      path.unshift(via[c])
      c = a === c ? b : a
    }
    return { corner: best, path }
  }

  // ----- Setup: 1-2-3-4-4-3-2-1. Bots aren't perfect, so each spot is misjudged a little.
  const appeal = (p: Player, c: number) => {
    const taste = style.opening
    if (taste === 'speed') return speedWith(p, c)
    const rate = [0, 0, 0, 0, 0]
    addIncome(rate, c)
    return R5.reduce((s, r) => s + rate[r] * taste[r] + (rate[r] && !p.rate[r] ? 1 : 0), 0)
  }
  const order = [...ps, ...[...ps].reverse()]
  order.forEach((p, turn) => {
    let best = -1
    let bestValue = -1
    for (let c = 0; c < CORNERS.length; c++) {
      if (!free(c)) continue
      const value = appeal(p, c) * (1 - style.slip + 2 * style.slip * rng())
      if (value > bestValue) { bestValue = value; best = c }
    }
    settle(p, best)
    if (turn >= seats) for (const t of CORNERS[best].tiles) if (res[t] >= 0) p.hand[res[t]]++
    // Point the road at the most promising free corner two steps away.
    let edge = -1
    let edgeValue = -1
    for (const e of CORNERS[best].edges) {
      if (road[e] >= 0) continue
      const mid = EDGES[e][0] === best ? EDGES[e][1] : EDGES[e][0]
      let value = 0
      for (const n of CORNERS[mid].corners) if (free(n)) value = Math.max(value, speedWith(p, n))
      if (value > edgeValue) { edgeValue = value; edge = e }
    }
    layRoad(p, edge)
  })

  const handSize = (p: Player) => p.hand[0] + p.hand[1] + p.hand[2] + p.hand[3] + p.hand[4]
  const stealRandom = (from: Player) => {
    let k = Math.floor(rng() * handSize(from))
    for (const r of R5) { if (k < from.hand[r]) { from.hand[r]--; return r } k -= from.hand[r] }
    return -1
  }
  const moveRobber = (p: Player) => {
    let best = -1
    let bestValue = -Infinity
    for (let t = 0; t < res.length; t++) {
      if (t === robber || res[t] < 0) continue
      let value = rng() * 0.5
      for (const c of TILE_CORNERS[t]) {
        if (!level[c]) continue
        value += owner[c] === p.id ? -50 : level[c] * pip[t] * (0.5 + points(ps[owner[c]]) / 5)
      }
      if (value > bestValue) { bestValue = value; best = t }
    }
    robber = best
    let victim: Player | null = null
    for (const c of TILE_CORNERS[best]) {
      if (!level[c] || owner[c] === p.id) continue
      const v = ps[owner[c]]
      if (handSize(v) > 0 && (!victim || points(v) > points(victim))) victim = v
    }
    if (victim) p.hand[stealRandom(victim)]++
  }
  const playKnight = (p: Player) => {
    p.cards.splice(p.cards.indexOf(KNIGHT), 1)
    p.knights++
    if (p.knights >= 3 && (armyOwner < 0 || p.knights > ps[armyOwner].knights)) armyOwner = p.id
    moveRobber(p)
  }

  /** What the player would most like to buy next. */
  const chooseGoal = (p: Player) => {
    const spot = expansion(p)
    let cost = CARD
    let kind = 'card'
    let value = deck.length ? 0.45 / (eta(CARD, p.hand, p.rate, p.ratio) + 2) : -1
    if (p.settlements.length && p.cities.length < 4) {
      const v = 1.15 / (eta(CITY, p.hand, p.rate, p.ratio) + 2)
      if (v > value) { value = v; cost = CITY; kind = 'city' }
    }
    if (spot) {
      const full = [1 + spot.path.length, 1 + spot.path.length, 1, 1, 0]
      const v = 1.2 / (eta(full, p.hand, p.rate, p.ratio) + 2)
      if (v > value) { value = v; cost = spot.path.length ? ROAD : SETTLEMENT; kind = spot.path.length ? 'road' : 'settlement' }
    }
    return value < 0 ? null : { kind, cost, spot }
  }

  /** Trade towards `cost` with other players, then with the bank. True once it can be paid for. */
  const gather = (p: Player, cost: number[]) => {
    for (let guard = 0; guard < 12; guard++) {
      const want = R5.find((r) => p.hand[r] < cost[r])
      if (want === undefined) return true
      let traded = false
      for (const give of R5) {
        if (p.hand[give] <= cost[give]) continue
        const partner = ps.find((o) => o !== p && o.hand[want] >= 2 && o.hand[give] === 0 && points(p) < 8)
        if (partner && rng() < 0.5) {
          partner.hand[want]--; partner.hand[give]++; p.hand[want]++; p.hand[give]--
          traded = true
          break
        }
      }
      if (traded) continue
      // Only pay the bank if the whole purchase is reachable, so cards aren't wasted.
      let swaps = 0
      let short = 0
      for (const r of R5) {
        const spare = p.hand[r] - cost[r]
        if (spare > 0) swaps += Math.floor(spare / p.ratio[r])
        else short -= spare
      }
      if (swaps < short) return false
      const give = R5.filter((r) => p.hand[r] - cost[r] >= p.ratio[r]).sort((a, b) => p.ratio[a] - p.ratio[b])[0]
      p.hand[give] -= p.ratio[give]
      p.hand[want]++
    }
    return false
  }

  for (let round = 1; round <= 150; round++) {
    for (const p of ps) {
      let played = false
      const blocked = TILE_CORNERS[robber].some((c) => owner[c] === p.id)
      if (p.cards.includes(KNIGHT) && (blocked || p.knights >= 1)) { playKnight(p); played = true }

      const roll = 2 + Math.floor(rng() * 6) + Math.floor(rng() * 6)
      if (roll === 7) {
        for (const o of ps) { const n = handSize(o); if (n > 7) for (let i = 0; i < n >> 1; i++) stealRandom(o) }
        moveRobber(p)
      } else {
        for (const t of byNumber[roll]) {
          if (t === robber) continue
          for (const c of TILE_CORNERS[t]) if (level[c]) ps[owner[c]].hand[res[t]] += level[c]
        }
      }

      for (let guard = 0; guard < 8; guard++) {
        const goal = chooseGoal(p)
        if (!goal) break
        if (!played && p.cards.length) {
          const i = p.cards.findIndex((c) => c !== KNIGHT)
          if (i >= 0) {
            const card = p.cards[i]
            const missing = R5.filter((r) => p.hand[r] < goal.cost[r])
            const useful = card === ROADS ? goal.spot?.path.length : missing.length
            if (useful) {
              if (card === ROADS) {
                for (const e of goal.spot!.path.slice(0, 2)) layRoad(p, e)
              } else if (card === PLENTY) {
                p.hand[missing[0]]++; p.hand[missing[1] ?? missing[0]]++
              } else {
                for (const o of ps) if (o !== p) { p.hand[missing[0]] += o.hand[missing[0]]; o.hand[missing[0]] = 0 }
              }
              p.cards.splice(i, 1); played = true; continue
            }
          }
        }
        if (!gather(p, goal.cost)) break
        for (const r of R5) p.hand[r] -= goal.cost[r]
        if (goal.kind === 'road') layRoad(p, goal.spot!.path[0])
        else if (goal.kind === 'settlement') { settle(p, goal.spot!.corner); updateLongest(ps) }
        else if (goal.kind === 'city') {
          const income = (c: number) => CORNERS[c].tiles.reduce((s, t) => s + pip[t], 0)
          const c = p.settlements.reduce((a, b) => (income(b) > income(a) ? b : a))
          p.settlements.splice(p.settlements.indexOf(c), 1)
          p.cities.push(c); level[c] = 2; addIncome(p.rate, c); p.worth.fill(0)
        } else {
          const card = deck.splice(Math.floor(rng() * deck.length), 1)[0]
          if (card === POINT) p.hidden++
          else p.fresh.push(card)
        }
        if (points(p) >= 10) break
      }
      p.cards.push(...p.fresh.splice(0))
      if (points(p) >= 10) return { winner: p.id, points: ps.map(points), rounds: round }
    }
  }
  return { winner: -1, points: ps.map(points), rounds: 150 }
}
