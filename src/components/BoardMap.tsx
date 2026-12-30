import { CORNERS, HARBOUR_SPOTS, HEXES, HEX_CORNERS, pips, type Board } from '../board'

const NAMES = { brick: 'Brick', lumber: 'Lumber', wool: 'Wool', grain: 'Grain', ore: 'Ore', desert: 'Desert' }

const points = (tile: number) => HEX_CORNERS[tile].map((c) => `${CORNERS[c].x},${CORNERS[c].y}`).join(' ')

/** The same board in words, row by row, for screen readers. */
const describe = (b: Board) => {
  let i = 0
  const rows = [3, 4, 5, 4, 3].map((len, row) => {
    const tiles = b.tiles.slice(i, (i += len)).map((t) => `${NAMES[t.resource]}${t.number ? ` ${t.number}` : ''}`)
    return `Row ${row + 1}: ${tiles.join(', ')}.`
  })
  const harbours = b.harbours.map((h) => (h === 'any' ? 'any 3 to 1' : `${h} 2 to 1`))
  return `${rows.join(' ')} Harbours clockwise from top left: ${harbours.join(', ')}.`
}

export function BoardMap({ board }: { board: Board }) {
  return (
    <svg className="map" viewBox="-5.75 -5 11.5 10" role="img" aria-label={describe(board)}>
      {HARBOUR_SPOTS.map(({ tile, corners }, i) => {
        const [a, b] = corners.map((c) => CORNERS[c])
        const hex = HEXES[tile]
        const x = hex.x + ((a.x + b.x) / 2 - hex.x) * 1.85
        const y = hex.y + ((a.y + b.y) / 2 - hex.y) * 1.85
        const kind = board.harbours[i]
        return (
          <g key={i} className={`harbour harbour--${kind}`}>
            <path d={`M${a.x} ${a.y}L${x} ${y}L${b.x} ${b.y}`} />
            <circle cx={x} cy={y} r="0.44" />
            <text x={x} y={kind === 'any' ? y + 0.11 : y - 0.01}>
              {kind === 'any' ? '3:1' : '2:1'}
            </text>
            {kind !== 'any' && (
              <text className="harbour__kind" x={x} y={y + 0.22}>
                {NAMES[kind]}
              </text>
            )}
          </g>
        )
      })}
      {board.tiles.map((t, i) => {
        const { x, y } = HEXES[i]
        const n = pips(t)
        return (
          <g key={i} className={`hex hex--${t.resource}`}>
            <polygon points={points(i)} />
            <text className="hex__name" x={x} y={t.number ? y - 0.38 : y + 0.09}>
              {NAMES[t.resource]}
            </text>
            {t.number && (
              <g className={n === 5 ? 'chit chit--hot' : 'chit'}>
                <circle cx={x} cy={y + 0.2} r="0.45" />
                <text x={x} y={y + 0.3}>
                  {t.number}
                </text>
                {Array.from({ length: n }, (_, p) => (
                  <circle key={p} className="chit__pip" cx={x + (p - (n - 1) / 2) * 0.11} cy={y + 0.46} r="0.036" />
                ))}
              </g>
            )}
          </g>
        )
      })}
    </svg>
  )
}
