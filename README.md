# Gridiron — browser football prototype (build 11)

A small original top-down American football game built with vanilla HTML, CSS, JavaScript, and Canvas, inspired by retro arcade football.

## Run locally
Open `index.html` in a modern browser. No build step or dependencies are required.

## Controls
| Input | Action |
| --- | --- |
| E | Snap the ball / continue |
| ← / → | Playcall screen: change offense (one of four systems) |
| ↑ / ↓ | Playcall screen: change play (the route art updates) |
| 1–0, -, = | Playcall screen: pick play 1–12 in the list |
| E | Playcall screen: lock in the play, then E again to snap |
| F | Flip the play and formation left/right |
| Q | Reopen the playbook before the snap |
| WASD or arrows | Move in the pocket; steer the ball carrier |
| Mouse | Aim: shows where the ball will go |
| Click | Throw to exactly that spot (lead receivers yourself). On an RPO you can click before the handoff to throw. |
| Shift (hold) | QB scramble: faster running, much less accurate throws (any QB movement adds some throw error; plant your feet for a clean throw) |
| Space | Dive |
| P | Punt (4th down) |
| K | Field goal (4th down or end of half) / extra point |

## What's in the game
- 11-on-11 against a 4-2-5 defense, from nine formations: shotgun (doubles, trips, split backs, bunch, empty), pistol, and three **under-center** looks (singleback, I-form with a fullback, two tight ends)
- Only four offenses, each a tab on the playcall screen with 12 plays (39 plays total; a few are shared between systems):
  - **Shanahan / McVay** (under center): inside and outside zone, orbit motion, jet sweep, toss, lead dive, outside-zone bootleg, Yankee, shallow cross, deep over, play-action post, slip screen
  - **Reid / spread West Coast** (shotgun): gun inside zone, draw, RPO slant, RPO bubble, mesh, smash, four verts, stick, tunnel screen, RB screen, flood, shallow digs
  - **Concept-driven / multiple** (Erhardt-Perkins and Payton): duo, counter, power, play-action post, deep over, snag, sail, dagger, mesh, TE screen, slip screen, four verts
  - **QB-centric option and power**: zone read, QB power, QB sweep, QB draw, QB sneak, RPO slant, power, bootleg, verticals, corner-post, deep cross, tunnel screen
- New play types: **screens** (the receiver waits behind the line and the linemen release downfield when you throw), **play-action** (linebackers and safeties bite on the fake, and the QB sells it before dropping), **bootlegs** (QB rolls out to the tight end side), **jet motion** (the slot receiver takes the handoff), **RPOs** (a run you can turn into a throw before the handoff), **zone read** (the backside end is left unblocked; if he crashes, the QB keeps it), and designed **QB runs**
- Under-center passes use a five-step drop and the QB takes the snap right behind the center
- 12 pass concepts and a wider run game: zone, duo, power, counter, toss, draw, lead dive. Runs vary: some get stuffed in the backfield, some find a crease, and a back with daylight hits another gear; all plays are flippable (F); man and zone coverage; occasional blitz
- Dynamic passing pocket: U-shaped protection that gets pushed back over time, bull / speed / bend / swim rushes, side-to-side moves to get around blockers, occasional beats, stunts, double teams, blitz pickup
- Deep balls are harder to complete, and defenders can get a hand on more of them
- Runs vary: some get stuffed in the backfield, some find a crease, and a back with daylight hits another gear
- Automatic dropback, scramble drill, QB scramble button, pursuit, dives, broken tackles
- Incompletions, interceptions, sacks, safeties, turnover on downs
- Punts, field goals, extra points, two-point tries
- Four 2:00 quarters; the away team's possessions are simulated play by play

## Football AI (`src/ai.js`)
- **Four defensive systems**: each game the other team runs one of the four macro schemes in `DEF` (`src/ai.js`). **Vic Fangio Two-High / Quarters** shows two safeties high, rarely blitzes and plays mostly zone; **Macdonald / Ravens Simulated Pressure & Disguise** shows a blitz look every snap but rushes four, dropping a lineman into a hook zone; **Chaos / Aggressive Pressure** (Spagnuolo or Flores) blitzes constantly (2-3 extra rushers possible) in either a man-heavy (Spagnuolo) or a disguised-zone (Flores) flavor; **Single-High / Attacking 4-3 Front** has a stronger four-man rush, a better run stop and a single-high Cover 1 / Cover 3 shell. The scheme shows in the scouting line under the drive card.
- **Adaptive defense**: on top of its scheme, the defense keeps a decaying scouting report (run/pass, depth, target, route, repeated plays, how long you hold the ball). From it, it stacks the box against the run, sinks safeties against deep shots, presses and sits on quick throws, brackets your favorite receiver, and keys on a play you repeat. Situation (down, distance, red zone, score, clock) shapes every call. Adjustments are capped (`AI.maxAdapt`), sometimes ignored (`AI.mixup`), and fade if you burn them, so changing your tendencies (or using Q to audible) punishes the defense.
- **Individual defenders**: each jersey gets per-game awareness, tackling, ball skills and speed. Awareness drives route anticipation, hip-turn delays on breaks, reaction to the ball, pursuit angles and angle errors; tackling skill and the runner's cut drive missed tackles.
- **CPU offense**: away drives are now played out play by play (shown on the drive card). One of the four offensive systems above and one of the four defensive systems is rolled each game; each has its own mix of runs, play-action, screens and QB runs. Playcalling depends on down/distance, field position, score and clock (hurry-up, clock-killing, 4th-down choices, two-point tries). The CPU QB reads the defense's look (blitz, box, shell, man/zone), audibles, throws away under pressure, adapts to what is working, and changes plan after stalled drives.
- **Throw reactions**: when you throw, non-target receivers (after a short, staggered delay) leave their routes to block the defenders closing on the catch, and every defender who can't reach the ball rallies toward the landing spot. Catch odds were raised (`catchClean/Stretch/Contested` in `TUNING`) so far fewer throws are lost to drops and break-ups.
- Tuning: `AI` at the top of `src/ai.js`.

## Playcalling (ESPN NFL 2K5 style)
- Each down opens the **playcall screen**: pick one of the four offenses across the top (← →), then a play from its list (↑ ↓ or the number keys). The right side draws the play as route art (colored routes per receiver, the run lane, play-action fakes and bootleg paths) and names its formation. E locks it in, E again snaps. Q reopens the playbook, F flips the play.
- The defense is still called before you choose, so picking a play that breaks your tendencies is how you beat its adjustments.
- Defensive playcalling was removed for now: when the other team has the ball, their drive is simulated automatically against a default defense.
- To add a play: add any new route to `ROUTES`, add a `P(...)` line in `PLAYS` with its formation, then list its name under an offense in `OFFENSES` (all in `src/game.js`). New formations go in `FORMATIONS` (`qb` is how far behind the line the QB stands, `uc: true` puts him under center).

## Where to change things
- `src/pocket.js`: `POCKET` (line-play tuning), `SET_POINTS` (pocket shape), `MOVES` (pass-rush moves)
- `src/game.js`: `TUNING`, `ATTRS` (player speed), `ROUTES`, `PLAYS`, `FORMATIONS`, `OFFENSES`, coverage
- `src/ai.js`: `AI` tuning, `OFF` (the four offense systems) / `DEF` team identities, scouting, CPU drive simulation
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
