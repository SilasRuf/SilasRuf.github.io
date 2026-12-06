# Gridiron — browser football prototype

A small original top-down American football game built with vanilla HTML, CSS, JavaScript, and Canvas, inspired by retro arcade football.

## Run locally
Open `index.html` in a modern browser. No build step or dependencies are required.

## Controls
| Input | Action |
| --- | --- |
| E | Snap the ball / continue |
| ← / → | Playcall screen: change formation |
| ↑ / ↓ | Playcall screen: change play (the route art updates) |
| 1–9 | Playcall screen: pick that play in the list |
| E | Playcall screen: lock in the play, then E again to snap |
| F | Flip the play and formation left/right |
| Q | Reopen the playbook before the snap |
| WASD or arrows | Move in the pocket; steer the ball carrier |
| Mouse | Aim: shows where the ball will go |
| Click | Throw to exactly that spot (lead receivers yourself) |
| Shift (hold) | QB scramble: faster running, much less accurate throws (any QB movement adds some throw error; plant your feet for a clean throw) |
| Space | Dive |
| P | Punt (4th down) |
| K | Field goal (4th down or end of half) / extra point |

## What's in the game
- 11-on-11: 11 personnel offense vs. a 4-2-5 defense
- Five formations (Shotgun, Trips, Split Backs, Bunch, Empty) with 8–10 plays each: 12 pass plays and 4 runs (dive, off tackle, sweep, draw), all flippable; man and zone coverage; occasional blitz
- Dynamic passing pocket: U-shaped protection that gets pushed back over time, bull / speed / bend / swim rushes, side-to-side moves to get around blockers, occasional beats, stunts, double teams, blitz pickup
- Deep balls are harder to complete, and defenders can get a hand on more of them
- Runs vary: some get stuffed in the backfield, some find a crease, and a back with daylight hits another gear
- Automatic dropback, scramble drill, QB scramble button, pursuit, dives, broken tackles
- Incompletions, interceptions, sacks, safeties, turnover on downs
- Punts, field goals, extra points, two-point tries
- Four 2:00 quarters; the away team's possessions are simulated play by play

## Football AI (build 10, `src/ai.js`)
- **Four defensive systems**: each game the other team runs one of the four macro schemes in `DEF` (`src/ai.js`). **Vic Fangio Two-High / Quarters** shows two safeties high, rarely blitzes and plays mostly zone; **Macdonald / Ravens Simulated Pressure & Disguise** shows a blitz look every snap but rushes four, dropping a lineman into a hook zone; **Chaos / Aggressive Pressure** (Spagnuolo or Flores) blitzes constantly (2-3 extra rushers possible) in either a man-heavy (Spagnuolo) or a disguised-zone (Flores) flavor; **Single-High / Attacking 4-3 Front** has a stronger four-man rush, a better run stop and a single-high Cover 1 / Cover 3 shell. The scheme shows in the scouting line under the drive card.
- **Adaptive defense**: on top of its scheme, the defense keeps a decaying scouting report (run/pass, depth, target, route, repeated plays, how long you hold the ball). From it, it stacks the box against the run, sinks safeties against deep shots, presses and sits on quick throws, brackets your favorite receiver, and keys on a play you repeat. Situation (down, distance, red zone, score, clock) shapes every call. Adjustments are capped (`AI.maxAdapt`), sometimes ignored (`AI.mixup`), and fade if you burn them, so changing your tendencies (or using Q to audible) punishes the defense.
- **Individual defenders**: each jersey gets per-game awareness, tackling, ball skills and speed. Awareness drives route anticipation, hip-turn delays on breaks, reaction to the ball, pursuit angles and angle errors; tackling skill and the runner's cut drive missed tackles.
- **CPU offense**: away drives are now played out play by play (shown on the drive card). One of five offensive identities and one of the four defensive systems is rolled each game. Playcalling depends on down/distance, field position, score and clock (hurry-up, clock-killing, 4th-down choices, two-point tries). The CPU QB reads the defense's look (blitz, box, shell, man/zone), audibles, throws away under pressure, adapts to what is working, and changes plan after stalled drives.
- **Throw reactions**: when you throw, non-target receivers (after a short, staggered delay) leave their routes to block the defenders closing on the catch, and every defender who can't reach the ball rallies toward the landing spot. Catch odds were raised (`catchClean/Stretch/Contested` in `TUNING`) so far fewer throws are lost to drops and break-ups.
- Tuning: `AI` at the top of `src/ai.js`.

## Playcalling (ESPN NFL 2K5 style)
- Each down opens the **playcall screen**: pick a formation across the top (← →), then a play from that formation's list (↑ ↓ or 1–9). The right side draws the play as route art (colored routes per receiver, the back's run lane). E locks it in, E again snaps. Q reopens the playbook, F flips the play.
- The defense is still called before you choose, so picking a play that breaks your tendencies is how you beat its adjustments.
- Defensive playcalling was removed for now: when the other team has the ball, their drive is simulated automatically against a default defense.
- To add a play, add a route to `ROUTES` if needed, a line in `PLAYS`, and list its name under the formations in `FORMATIONS` (`src/game.js`).

## Where to change things
- `src/pocket.js`: `POCKET` (line-play tuning), `SET_POINTS` (pocket shape), `MOVES` (pass-rush moves)
- `src/game.js`: `TUNING`, `ATTRS` (player speed), `ROUTES`, `PLAYS`, `FORMATIONS`, coverage
- `src/ai.js`: `AI` tuning, `OFF`/`DEF` team identities, scouting, CPU drive simulation
- `src/render.js`: drawing and camera
- `src/main.js`: input and HUD

## GitHub Pages
1. Create a public GitHub repository.
2. Upload the contents of this folder (not the enclosing folder).
3. In repository Settings → Pages, choose Deploy from a branch.
4. Select `main` and `/(root)`, then Save.

The game will be published at `https://YOUR-USERNAME.github.io/REPOSITORY-NAME/`.

## Current limitations
No menus, franchise mode, penalties, fumbles, kickoffs/returns, overtime, or sound yet.
