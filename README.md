# Gridiron — browser football prototype

A small original top-down American football game built with vanilla HTML, CSS, JavaScript, and Canvas, inspired by retro arcade football.

## Run locally
Open `index.html` in a modern browser. No build step or dependencies are required.

## Controls
| Input | Action |
| --- | --- |
| E | Snap the ball / continue |
| 1–6 | Pick a play from the playbook before the snap (Q still cycles) |
| 1–4 | On defense: call your coverage (E lets the assistant call it) |
| WASD or arrows | Move in the pocket; steer the ball carrier |
| Mouse | Aim: shows where the ball will go |
| Click | Throw to exactly that spot (lead receivers yourself) |
| Shift (hold) | QB scramble: faster running, much less accurate throws (any QB movement adds some throw error; plant your feet for a clean throw) |
| Space | Dive |
| P | Punt (4th down) |
| K | Field goal (4th down or end of half) / extra point |

## What's in the game
- 11-on-11: 11 personnel offense vs. a 4-2-5 defense
- Four pass plays and two run plays; man and zone coverage; occasional blitz
- Dynamic passing pocket: U-shaped protection that gets pushed back over time, bull / speed / bend / swim rushes, side-to-side moves to get around blockers, occasional beats, stunts, double teams, blitz pickup
- Deep balls are harder to complete, and defenders can get a hand on more of them
- Runs vary: some get stuffed in the backfield, some find a crease, and a back with daylight hits another gear
- Automatic dropback, scramble drill, QB scramble button, pursuit, dives, broken tackles
- Incompletions, interceptions, sacks, safeties, turnover on downs
- Punts, field goals, extra points, two-point tries
- Four 2:00 quarters; the away team's possessions are simulated play by play

## Football AI (build 9, `src/ai.js`)
- **Adaptive defense**: the defense keeps a decaying scouting report (run/pass, depth, target, route, repeated plays, how long you hold the ball). From it, it stacks the box against the run, sinks safeties against deep shots, presses and sits on quick throws, brackets your favorite receiver, and keys on a play you repeat. Situation (down, distance, red zone, score, clock) shapes every call. Adjustments are capped (`AI.maxAdapt`), sometimes ignored (`AI.mixup`), and fade if you burn them, so changing your tendencies (or using Q to audible) punishes the defense.
- **Individual defenders**: each jersey gets per-game awareness, tackling, ball skills and speed. Awareness drives route anticipation, hip-turn delays on breaks, reaction to the ball, pursuit angles and angle errors; tackling skill and the runner's cut drive missed tackles.
- **CPU offense**: away drives are now played out play by play (shown on the drive card). Five offensive and four defensive team identities are rolled each game. Playcalling depends on down/distance, field position, score and clock (hurry-up, clock-killing, 4th-down choices, two-point tries). The CPU QB reads the defense's look (blitz, box, shell, man/zone), audibles, throws away under pressure, adapts to what is working, and changes plan after stalled drives.
- **Throw reactions**: when you throw, non-target receivers (after a short, staggered delay) leave their routes to block the defenders closing on the catch, and every defender who can't reach the ball rallies toward the landing spot. Catch odds were raised (`catchClean/Stretch/Contested` in `TUNING`) so far fewer throws are lost to drops and break-ups.
- Tuning: `AI` at the top of `src/ai.js`.

## Playcalling and defense (groundwork)
- **Playbook**: the six base plays sit in a strip at the bottom of the screen. Press 1–6 (or Q) before the snap. The defense is called *before* you choose, so picking a play that breaks your tendencies is how you beat its adjustments.
- **Your defense**: when the away team gets the ball you call a base defense — COVER 3, COVER 2, MAN PRESS or BLITZ (`DEF_CALLS` in `src/ai.js`). It feeds the play-by-play CPU offense, whose quarterback reads it and audibles; each call has a strength and a weakness. Press E to let the assistant coordinator call it.
- Next steps: playable defensive snaps using the same calls, more plays per category, formations.

## Where to change things
- `src/pocket.js`: `POCKET` (line-play tuning), `SET_POINTS` (pocket shape), `MOVES` (pass-rush moves)
- `src/game.js`: `TUNING`, `ATTRS` (player speed), `ROUTES`, `PLAYS`, coverage
- `src/ai.js`: `AI` tuning, `OFF`/`DEF` team identities, scouting, defensive calls, CPU drive simulation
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
