# What makes a Catan board fair?

**Short answer:** a board is fair when your place in the turn order doesn't decide whether you win. Keeping 6s and 8s apart doesn't achieve that on its own. A fuller set of setup rules helps a little. Playing test games on many boards and keeping the most even ones helps a lot, as long as people play roughly like the bots that did the testing.

## What others have found

The original pages were blocked from the environment this was written in, so this section relies on search excerpts, not full readings.

- [Board Game Analysis](https://www.boardgameanalysis.com/the-fair-catan-board-quest/) defines a fair board as one where all players have an equal chance of good starting spots, whatever the turn order. They found most boards favour somebody, but not always the same seat. In a [follow-up](https://www.boardgameanalysis.com/fair-catan-boards-this-time-with-resources/) they found some boards that look balanced weren't fair once resources were counted.
- [Seeding for Success](https://arxiv.org/abs/2503.02686), a research paper using game-playing agents, found that the board shuffle matters much more to who wins than the dice do. Depending on the random seed, the first player's chance of winning ranged from 4% to 56% in 95% of games.
- [A MATLAB study of 80,000 boards](https://medium.com/codex/the-best-and-worst-catan-board-setups-989df4ba550a) found the worst ones cluster 6s and 8s in the middle.
- Studies disagree on which seat is best. The first seat won [27.6% of 10,000 simulated games](https://hearthsea.com/blog/catan-simulation/) in one and 22% in the paper above. It depends on the bots.
- The [official rules](https://catancollector.com/images/versions/pdf/5th-2015-catan-base-rules-mayfair.pdf) for a shuffled setup say red numbers (6 and 8) shouldn't be adjacent.

## How boards are tested

[`src/bots.ts`](../src/bots.ts) plays whole games: opening placement, roads, settlements, cities, development cards, the robber, harbours, trading, longest road and largest army, to 10 points. On shuffled boards a game takes about 74 rolls, in line with real games, and the first of four seats wins about 28%.

Bots come in different styles, because people value spots differently. A "sharp" bot works out how fast a spot pays for things. A "casual" bot counts dots and likes variety.

The score is the **typical gap**: how far a seat's win rate usually is from even (25% with four players). It's a root mean square, with the part caused by a limited number of games subtracted.

## Which features matter

I had sharp bots play 500 games on each of 1,800 shuffled boards, then checked which features went with uneven wins. This was a one-off analysis; the script isn't in the repo. 0 means no link and 1 a perfect one.

| Feature of the board | Correlation with unfairness |
|---|---|
| 6s and 8s touching | 0.06 |
| Same resource touching | 0.04 |
| Same number touching | −0.05 |
| Uneven dots per resource | −0.05 |
| Most dots on one corner | 0.08 |
| Gap between the best and 8th best corner | 0.10 |
| Uneven openings, counting dots only | 0.11 |
| **Uneven openings, counting resources, variety and harbours** | **0.38** |

"Openings" means simulating the 1-2-3-4-4-3-2-1 placement and comparing what each seat ends up with. The values it uses were fitted on half the boards and scored on the other half. A dot on ore or grain came out worth more than one on wool.

So a tidy-looking board isn't necessarily a fair one. What matters is whether the last seats can still get openings as good as the first ones.

## How the generator works

1. Shuffle, then swap tiles until the table rules hold: 6s and 8s apart, 2 and 12 apart, equal numbers apart, at most two pairs of matching neighbours, and every resource within one dot of its share. Only the first is official. Together they make seats slightly fairer, and they stop a resource drying up and match what players expect. It does this 100 times.
2. Keep the 16 boards with the most even simulated openings.
3. Play 120 games on each, half with sharp bots and half with casual ones. Keep the best 5, play 400 more on each, and keep the most even one.
4. Play 500 **new** games on that board. Those are the percentages shown in the app. Reusing the games that picked it would make it look fairer than it is.

The app does this three times in parallel, so you get three boards, different every time.

## Results

Typical gap with four players: 90 boards per method, 500 fresh games per board for each kind of bot. Lower is fairer.

| How the board was made | Sharp | Casual | Ore and grain fans* | Road builders* |
|---|---|---|---|---|
| Pure shuffle | 7.8% | 4.3% | 6.7% | 6.8% |
| Shuffle, 6s and 8s apart | 8.1% | 4.0% | 7.4% | 7.2% |
| Table rules (step 1) | 6.9% | 3.5% | 6.1% | 5.4% |
| Table rules + even openings (steps 1–2) | 6.2% | 3.3% | 5.4% | 5.7% |
| **The app's generator (steps 1–3)** | **3.3%** | **2.1%** | **5.7%** | **5.8%** |

\* The generator never uses these styles, so they show how well its boards hold up with different players. Each number is accurate to within about 1 point (95% range).

- **For the styles it tests with, the generator halves the gap.** Lopsided boards, where one seat wins at least 35% of games, fell from 41% to 3% with sharp bots and from 6% to 0% with casual ones.
- **For styles it has never seen, the gain is small:** about a sixth less than a pure shuffle. That is what the table rules manage alone, so the test games add nothing there.
- **Keeping 6s and 8s apart made no measurable difference by itself.**

With three players (40 boards, 400 games each; even is 33%) the pattern is similar but the numbers are rougher. Pure shuffle against the generator: sharp 7.5% to 2.9%, casual 5.0% to 2.7%, ore and grain fans 8.5% to 7.1%, road builders 8.0% to 5.8%.

## Limits

- There is no provably fairest board. There are about 10²⁹ ways to lay one out, and fairness depends on how people play.
- An early version chose boards using sharp bots only. It cut the gap from 7.3% to 2.3% for sharp bots, and did nothing for casual ones (3.8% to 3.7%). That's why two styles are used now, and why boards are also judged by two styles the generator never sees.
- The bots are simpler than people. They swap cards one for one, don't bargain, don't gang up on the leader beyond the robber, and ignore the bank running out of cards. No games between people were tested.
- Harbour positions follow the standard frame. The type on each one is shuffled, so use the loose harbour tokens if your frame has them printed.

Run the comparison yourself with `npm run test:boards`. It takes a minute or two. The tables above came from `npm run test:boards -- 4 90 500 77` and `npm run test:boards -- 3 40 400 78`.
