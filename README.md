# Gridiron — browser football prototype

A small original top-down American football game built with vanilla HTML, CSS, JavaScript, and Canvas, inspired by retro arcade football.

## Run locally
Open `index.html` in a modern browser. No build step or dependencies are required.

## Controls
| Input | Action |
| --- | --- |
| E | Snap the ball / continue |
| Q | Change the play before the snap |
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
- Four 2:00 quarters; the away team's possessions are simulated

## Where to change things
- `src/pocket.js`: `POCKET` (line-play tuning), `SET_POINTS` (pocket shape), `MOVES` (pass-rush moves)
- `src/game.js`: `TUNING`, `ATTRS` (player speed), `ROUTES`, `PLAYS`, coverage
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
