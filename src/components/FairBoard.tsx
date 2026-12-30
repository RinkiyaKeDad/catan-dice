import { useEffect, useState } from 'react'
import { RESOURCES, TILE_COUNTS, resourcePips } from '../board'
import { useFairBoards } from '../useFairBoards'
import { BoardMap } from './BoardMap'

type Props = { players: number; onBack: () => void }

const ORDINALS = ['1st', '2nd', '3rd', '4th']

export function FairBoard({ players, onBack }: Props) {
  const { boards, progress, failed, make } = useFairBoards()
  const [seats, setSeats] = useState(() => (players === 3 || players === 4 ? players : (boards[0]?.seats ?? 4)))
  const [version, setVersion] = useState(0)
  const working = progress !== null

  // First visit: go straight to making boards.
  useEffect(() => {
    if (boards.length === 0) make(seats)
  }, [])

  const remake = (n: number) => {
    setSeats(n)
    setVersion(0)
    make(n)
  }

  const shown = boards[version]
  const games = shown?.wins.reduce((s, w) => s + w, 0) ?? 0

  return (
    <main className="board">
      <header className="bar">
        <h1>Fair board</h1>
        <button className="btn btn--ghost btn--sm" onClick={onBack}>
          Back to dice
        </button>
      </header>

      {shown && !working && (
        <>
          <div className="choice" role="group" aria-label="Board version">
            {boards.map((_, i) => (
              <button key={i} aria-pressed={i === version} onClick={() => setVersion(i)}>
                Board {i + 1}
              </button>
            ))}
          </div>
          <BoardMap board={shown.board} />
          <section aria-labelledby="seats">
            <h2 id="seats">Wins by turn order</h2>
            <dl className="seats">
              {shown.wins.map((w, i) => (
                <div key={i}>
                  <dt>{ORDINALS[i]}</dt>
                  <dd>{Math.round((w / games) * 100)}%</dd>
                </div>
              ))}
            </dl>
            <p className="muted note">
              From {games} test games between bots, played after this board was chosen. A perfectly even board would
              give {shown.seats === 3 ? '33%' : '25%'} each. Luck moves these by 2 to 4 points.
            </p>
          </section>
        </>
      )}

      {working && (
        <div className="working">
          <p>Playing test games to find three fair boards</p>
          <progress value={progress} aria-label="Finding boards" />
        </div>
      )}
      {failed && <p className="empty">Couldn’t make boards on this device. Reload the page and try again.</p>}

      <div className="board__make">
        <div className="choice" role="group" aria-label="Number of players">
          {[3, 4].map((n) => (
            <button key={n} aria-pressed={n === seats} onClick={() => n !== seats && remake(n)}>
              {n} players
            </button>
          ))}
        </div>
        <button className="btn btn--primary" onClick={() => remake(seats)} disabled={working}>
          Make 3 new boards
        </button>
      </div>

      {shown && !working && (
        <section aria-labelledby="why">
          <h2 id="why">Why this board is fair</h2>
          <p>
            A board is fair when your place in the turn order doesn’t decide whether you win. So that is what gets
            tested: bots play thousands of games on the most promising boards, and the one with the most even wins is
            kept.
          </p>
          <p>It also follows these table rules:</p>
          <ul>
            <li>6s and 8s never touch. This one is in the official rules.</li>
            <li>2 and 12 never touch, and neither do two of the same number.</li>
            <li>At most two pairs of neighbouring tiles share a resource.</li>
            <li>Every resource gets its share of good numbers, within one dot:</li>
          </ul>
          <table className="players">
            <thead>
              <tr>
                <th scope="col">Resource</th>
                <th scope="col">Tiles</th>
                <th scope="col">Dots</th>
              </tr>
            </thead>
            <tbody>
              {resourcePips(shown.board).map((dots, i) => (
                <tr key={RESOURCES[i]}>
                  <th scope="row">{RESOURCES[i][0].toUpperCase() + RESOURCES[i].slice(1)}</th>
                  <td>{TILE_COUNTS[RESOURCES[i]]}</td>
                  <td>{dots}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <h2>What the tests showed</h2>
          <p>
            With four players, boards made this way had about half the gap between seats that a plain shuffle has. That
            holds for the two play styles used in testing. For styles the generator hadn’t seen, the gap shrank by about a
            sixth. Keeping 6s and 8s apart made no difference on its own.
          </p>
          <p>
            No board can be proven the fairest: there are about 10<sup>29</sup> of them, and the answer depends on how
            people play. The bots are simpler than people, so treat this as a head start, not a guarantee.
          </p>
          <p>
            <a href="https://github.com/RinkiyaKeDad/catan-dice/blob/main/docs/fair-boards.md">Method, results and sources</a>
          </p>
        </section>
      )}
    </main>
  )
}
