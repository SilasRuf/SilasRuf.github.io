// The passing pocket: protection assignments, pass-rush moves, and blocking matchups.
// Active on pass plays while the quarterback still has the ball (and while it is in the air).
// These methods are added to FootballGame, so `this` is the game.
(() => {
  const { MID, FIELD_W, clamp, dist, rand, drive, seek } = window.FootballCore;

  // Everything that controls how the line play feels.
  const POCKET = {
    dropDepth: 7.4,          // yards behind the line where the QB sets up
    pushPace: 3.2,           // how fast the rush walks blockers backward
    wearRate: 0.48,          // extra push per second as the linemen tire
    beatRate: 0.012,         // chance per second that one rusher powers straight through
    moveEvery: [0.55, 1.1],  // seconds between a rusher's attempts to get around
    moveTime: [0.45, 0.65],  // how long one side-to-side attempt lasts
    moveSpeed: 2.1,          // how fast the rusher works sideways (yd/s)
    aroundChance: 0.11,      // chance that an attempt gets around the blocker
    winGap: 0.85,            // sideways yards a rusher needs to clear the blocker's shoulder
    earliestWin: 0.9,        // seconds after the snap before anyone can get around
    playPace: [0.7, 1.25],   // each snap rolls a push speed, so some pockets last longer
    chaseRate: 0.45,         // extra chance per second to disengage when the QB leaves the pocket
    ratingWeight: 0.8,       // how much a talent mismatch matters
    surge: [-0.2, 2.4],      // push swings between the blocker anchoring and the rusher driving
    surgeTime: [0.4, 0.9],
    doubleTeam: 0.65,         // rusher progress multiplier against two blockers
    stuntChance: 0.24,
    stuntMissChance: 0.28,   // chance the line is slow to sort out a stunt
    contact: 1.25            // yards at which a blocker can lock on
  };

  // Set points for LT, LG, C, RG, RT as [yards behind the line, yards from center].
  // Together they form the U around the quarterback.
  const SET_POINTS = [[4.8, -6.4], [2.7, -3.2], [2.1, 0], [2.7, 3.2], [4.8, 6.4]];

  // push = drive toward the QB, rim = travel around the pocket (both yd/s).
  const MOVES = {
    bull:  { push: 0.85, rim: 0 },
    speed: { push: 0.6, rim: 1.15 },
    bend:  { push: 0.7, rim: 0.9 },
    swim:  { push: 0.7, rim: 0 }
  };

  const unit = (dx, dy) => { const l = Math.hypot(dx, dy) || 1; return { x: dx / l, y: dy / l }; };
  const pick = list => list[Math.floor(Math.random() * list.length)];

  const methods = {
    pocketActive() {
      return this.state === "live" && this.play.type === "pass" && !this.carrier &&
        (this.ball.state === "qb" || this.ball.state === "air");
    },

    // Talent is rolled once per game so some matchups are consistently harder.
    rating(player) {
      const key = player.team + player.num;
      if (!this.ratings[key]) this.ratings[key] = rand(0.8, 1.2);
      // An attacking front (ai.js) gets a better rush from its linemen.
      return this.ratings[key] * (player.team === "def" && player.pos === "DL" ? this.oppTeam.def.rush || 1 : 1);
    },

    setupProtection() {
      const line = this.offense.slice(0, 5);
      const rushers = this.defense.filter(d => d.job === "rush");
      this.pocketRef = { x: this.qb.x, y: this.qb.y };
      this.dropSpot = { x: Math.max(-8.5, this.ballOn - POCKET.dropDepth), y: MID };
      this.dropback = { ...this.dropSpot };          // cleared once you move the QB

      this.pace = rand(...POCKET.playPace);
      line.forEach((o, i) => { o.slot = i; o.mark = null; o.helping = null; o.confused = 0; o.beaten = 0; });
      const front = rushers.filter(d => d.pos === "DL").sort((a, b) => a.y - b.y);
      [line[0], line[1], line[3], line[4]].forEach((o, i) => { o.mark = front[i] || null; });
      // The center takes the first blitzer, otherwise he helps wherever needed.
      line[2].mark = rushers.find(d => d.pos !== "DL") || null;

      front.forEach((d, i) => {
        const edge = i === 0 || i === front.length - 1;
        const roll = Math.random();
        const move = edge
          ? (roll < 0.45 ? "speed" : roll < 0.75 ? "bend" : "bull")
          : (roll < 0.55 ? "bull" : "swim");
        d.rush = this.newRush(move, edge, d.y < MID ? -1 : 1);
      });
      for (const d of rushers) if (d.pos !== "DL") d.rush = this.newRush("bull", false, d.y < MID ? -1 : 1);

      this.stunt = null;
      if (front.length === 4 && Math.random() < POCKET.stuntChance) this.setupStunt(front, line);

      const rb = this.rb;
      rb.protecting = rb.assignment === "check" && rb.x < this.ballOn - 3;   // a back split wide runs his route instead
    },

    newRush(move, edge, side) {
      return {
        move, edge, side, time: 0, engagedFor: 0, surge: 0.8, surgeGoal: 0.8, surgeTime: 0,
        turned: false, path: [], wait: 0, countered: false, beaten: false, slip: null,
        work: null, gap: 0, lean: 0, nextMove: 0
      };
    },

    // Two neighbors cross: one slants into the other's gap, the partner loops behind him.
    setupStunt(front, line) {
      const [first, second] = pick([[1, 2], [2, 1], [1, 0], [2, 3], [0, 1], [3, 2]]);
      const a = front[first], b = front[second], L = this.ballOn;
      a.rush.path = [{ x: L - 0.9, y: b.y + (a.y < b.y ? 0.5 : -0.5) }];
      b.rush.wait = rand(0.35, 0.55);
      b.rush.path = [{ x: L + 0.7, y: (a.y + b.y) / 2 }, { x: L - 1.2, y: a.y + (a.y < b.y ? -0.4 : 0.4) }];
      // Interior and loop paths finish straight at the quarterback.
      a.rush.edge = b.rush.edge = false;
      a.rush.move = "swim"; b.rush.move = "bull";
      const blocker = line.find(o => o.mark === b);
      const missed = Math.random() < POCKET.stuntMissChance;
      if (blocker) blocker.confused = b.rush.wait + (missed ? rand(0.35, 0.65) : rand(-0.15, 0.05));
      this.stunt = { penetrator: a, looper: b };
    },

    updatePocket(dt) {
      const qb = this.qb, ref = this.pocketRef, live = this.ball.state === "qb";
      // The line shifts the pocket toward the QB with a little delay.
      const follow = Math.min(1, dt * 3.5);
      ref.x += (qb.x - ref.x) * follow; ref.y += (qb.y - ref.y) * follow;

      for (const d of this.defense) {
        if (d.job !== "rush") continue;
        d.rush.time += dt;
        d.boost = Math.max(0, (d.boost || 0) - dt);
        if (d.engaged && !d.engaged.blocking) d.engaged = null;
      }

      const blockers = this.offense.slice(0, 5).filter(o => !o.released);   // linemen released on a screen are not in the pocket
      if (this.rb.protecting) this.updateBackProtection(blockers);
      for (const o of blockers) {
        o.blocking = true;
        o.confused = Math.max(0, (o.confused || 0) - dt);
        o.helping = null;
        if (o.mark && o.mark.engaged && o.mark.engaged !== o) o.mark = null;
        // A beaten blocker keeps chasing unless someone else is loose and needs him.
        if (o.mark && !o.mark.engaged) {
          o.beaten = dist(o, qb) > dist(o.mark, qb) + 0.4 && o.mark.rush.time > 0.8 ? o.beaten + dt : 0;
          const needed = this.defense.some(d => d.job === "rush" && !d.engaged && d !== o.mark &&
            dist(o, qb) < dist(d, qb) && !blockers.some(b => b.mark === d));
          if (o.beaten > 0.7 && needed) { o.mark = null; o.beaten = 0; }
        }
      }

      if (live) this.pickUpFreeRushers(blockers);
      for (const o of blockers) {
        if (o.stun > 0) { drive(o, 0, 0, dt); continue; }   // leftover from open-field play
        if (o.mark && o.mark.engaged === o) continue;         // moved with the matchup below
        this.moveBlocker(o, dt);
      }

      for (const d of this.defense) {
        if (d.job !== "rush") continue;
        if (d.engaged) this.updateMatchup(d, d.engaged, dt, live);
        else if (live) this.moveRusher(d, dt);
      }
      if (live) this.makeContact(blockers);
    },

    // The back stays in to catch anyone who comes free, then leaks out.
    updateBackProtection(blockers) {
      const rb = this.rb;
      const threat = this.defense.some(d => d.job === "rush" && !d.engaged && dist(d, this.qb) < 5.5);
      if ((this.playTime > 1.7 && !threat && !(rb.mark && rb.mark.engaged === rb)) || this.playTime > 4.5) {
        if (rb.mark?.engaged === rb) rb.mark.engaged = null;
        rb.protecting = false; rb.blocking = false; rb.mark = null;
        return;
      }
      blockers.push(rb);
    },

    // Uncovered blockers take loose rushers first, then double-team the biggest problem.
    pickUpFreeRushers(blockers) {
      const qb = this.qb;
      const idle = blockers.filter(o => !o.mark && o.stun <= 0);
      const loose = this.defense
        .filter(d => d.job === "rush" && !d.engaged && !blockers.some(o => o.mark === d && o.stun <= 0))
        .sort((a, b) => dist(a, qb) - dist(b, qb));
      for (const d of loose) {
        // Only someone who can still get between the rusher and the QB should try.
        const helper = idle.filter(o => !o.mark && dist(o, qb) < dist(d, qb) + 0.6 && dist(o, d) < 6)
          .sort((a, b) => dist(a, d) - dist(b, d))[0];
        if (helper) helper.mark = d;
      }
      for (const o of idle) {
        if (o.mark) continue;
        const target = this.defense
          .filter(d => d.job === "rush" && d.engaged && dist(o, d) < 4.2 && !blockers.some(b => b !== o && b.helping === d))
          .sort((a, b) => dist(a, qb) - dist(b, qb))[0];
        if (target) o.helping = target;
      }
    },

    setPoint(o) {
      const L = this.ballOn, ref = this.pocketRef;
      if (o.pos !== "OL") return { x: ref.x + 1.5, y: ref.y - 2.2 };   // running back
      const [depth, wide] = SET_POINTS[o.slot];
      const slideX = (ref.x - this.dropSpot.x) * (this.playTime > 1 ? 0.6 : 0);
      const slideY = (ref.y - MID) * 0.65;
      return { x: clamp(L - depth + slideX, -9, L - 0.6), y: clamp(MID + wide + slideY, 2, FIELD_W - 2) };
    },

    moveBlocker(o, dt) {
      const qb = this.qb, set = this.setPoint(o);
      if (o.helping) {                                    // second man on a double team
        const d = o.helping, to = unit(qb.x - d.x, qb.y - d.y);
        const side = o.y < d.y ? -1 : 1;
        seek(o, d.x + to.x * 0.7, d.y + to.y * 0.7 + side * 0.85, dt, o.speed, true);
        return;
      }
      const m = o.mark;
      if (!m) return seek(o, set.x, set.y, dt, o.speed * 0.85);
      // Mirror: stay on the line between the rusher and the quarterback, no farther
      // out than this blocker's set depth.
      const to = unit(m.x - qb.x, m.y - qb.y);
      const gap = dist(m, qb);
      const radius = clamp(Math.min(gap - 0.9, Math.hypot(set.x - qb.x, set.y - qb.y)), 1.3, 9);
      let tx = qb.x + to.x * radius, ty = qb.y + to.y * radius;
      if (gap > radius + 3) { tx = (tx + set.x) / 2; ty = (ty + set.y) / 2; }
      tx = Math.min(tx, this.ballOn - 0.4);
      // Confused blockers react late; tackles kick-slide quickly.
      const quick = o.confused > 0 ? 0.4 : (o.slot === 0 || o.slot === 4) ? 1.06 : 1;
      seek(o, tx, ty, dt, o.speed * quick, true);
    },

    moveRusher(d, dt) {
      const r = d.rush, qb = this.qb;
      if (d.stun > 0) { d.vx *= 0.85; d.vy *= 0.85; return; }
      if (d.react > 0 && this.playTime < 0.35) return;
      const speed = d.speed * (d.boost > 0 ? 1.28 : 1) *
        (this.playTime > 7 ? 1.28 : this.playTime > 5 ? 1.12 : 1);       // no running in circles forever

      if (r.wait > 0) {                                   // stunt looper pauses at the line
        r.wait -= dt;
        return seek(d, d.x - 0.6, d.y, dt, 1.4, false);
      }
      if (r.path.length) {
        const spot = r.path[0];
        if (Math.hypot(spot.x - d.x, spot.y - d.y) < 0.8) r.path.shift();
        else return seek(d, spot.x, spot.y, dt, speed * 1.08, false);
      }

      if (r.slip) {                                       // working past the blocker's shoulder
        r.slip.time -= dt;
        const to = unit(qb.x - d.x, qb.y - d.y);
        const across = this.sideStep(to, r.slip.side);
        const dir = unit(to.x * 0.55 + across.x * 0.85, to.y * 0.55 + across.y * 0.85);
        if (r.slip.time <= 0) r.slip = null;
        return drive(d, dir.x * speed * 0.9, dir.y * speed * 0.9, dt);
      }

      if (r.edge && !r.turned && (r.move === "speed" || r.move === "bend")) {
        const tackle = this.offense[r.side < 0 ? 0 : 4];
        // Once level with the tackle or the quarterback, flatten out and close.
        if (d.x < Math.max(tackle.x - 0.5, qb.x + 1.2) || dist(d, qb) < 3.2) r.turned = true;
        else if (r.move === "speed") {
          return seek(d, tackle.x - 1.4, tackle.y + r.side * 2.4, dt, speed * 1.15, false);
        } else {
          const to = unit(qb.x - d.x, qb.y - d.y);
          let px = -to.y, py = to.x;
          if (py * r.side < 0) { px = -px; py = -py; }    // swing toward the outside
          const dir = unit(to.x * 0.75 + px * 0.65, to.y * 0.75 + py * 0.65);
          return drive(d, dir.x * speed * 1.1, dir.y * speed * 1.1, dt);
        }
      }
      seek(d, qb.x + qb.vx * 0.25, qb.y + qb.vy * 0.25, dt, speed, false);
    },

    // Lock up any blocker who is in position on his man (or free and in the way).
    makeContact(blockers) {
      const qb = this.qb;
      for (const d of this.defense) {
        if (d.job !== "rush" || d.engaged || d.immune > 0 || d.stun > 0) continue;
        const o = blockers
          .filter(b => b.stun <= 0 && b.confused <= 0 && (b.mark === d || !b.mark) && this.isSet(b, d) &&
            dist(b, d) < POCKET.contact && dist(b, qb) < dist(d, qb) + 0.25)
          .sort((a, b) => (b.mark === d) - (a.mark === d) || dist(a, d) - dist(b, d))[0];
        if (!o) continue;
        for (const other of blockers) if (other !== o && other.mark === d) other.mark = null;
        o.mark = d; o.helping = null; d.engaged = o;
        Object.assign(d.rush, {
          engagedFor: 0, path: [], wait: 0, slip: null,
          work: null, gap: 0, nextMove: rand(0.2, 0.7)
        });
      }
    },

    // Blockers give ground to their set depth before locking on, which forms the U.
    isSet(o, d) {
      if (this.playTime > 1.1 || d.rush.beaten) return true;
      const set = this.setPoint(o);
      return dist(d, this.qb) < dist(set, this.qb) + 1.1 || dist(o, set) < 0.8;
    },

    // The direction across a block, toward one sideline (side = -1 top, 1 bottom).
    sideStep(toQB, side) {
      let x = -toQB.y, y = toQB.x;
      if (y * side < 0) { x = -x; y = -y; }
      return { x, y };
    },

    // A rusher picks a shoulder and tries to work around it. Whether he gets
    // there is decided up front; the blocker slides with him either way.
    startMove(d, o, edge, helper) {
      const r = d.rush;
      // Edge rushers usually go outside. Anyone avoids the side the helper is on.
      let side = r.edge ? (Math.random() < 0.75 ? r.side : -r.side) : (Math.random() < 0.5 ? -1 : 1);
      if (helper) side = helper.y < d.y ? 1 : -1;
      else if (!r.edge && r.lean && Math.random() < 0.65) side = -r.lean;   // fake one way, go the other
      r.lean = side;
      const late = Math.max(0, this.playTime - 3) * 0.05;
      const odds = this.playTime < POCKET.earliestWin ? 0
        : (POCKET.aroundChance * clamp(1 + edge * 2, 0.4, 1.8) + late) * (helper ? 0.25 : 1);
      const wins = Math.random() < odds;
      const time = rand(...POCKET.moveTime);
      // A winning move opens the full gap; otherwise the blocker stays in front.
      r.work = { side, wins, time, left: time, reach: wins ? POCKET.winGap : POCKET.winGap * rand(0.25, 0.65) };
    },

    // A locked-up pair moves as one. Mostly the rusher walks the blocker back
    // (or around the corner), while working side to side to get past him.
    updateMatchup(d, o, dt, live) {
      const r = d.rush, qb = this.qb;
      const helper = this.offense.find(b => b.helping === d && dist(b, d) < 1.9);
      const edge = (this.rating(d) - this.rating(o) * (o.pos === "OL" ? 1 : 0.8)) * POCKET.ratingWeight;
      r.engagedFor += dt;

      // Now and then a rusher wins with pure power. This is rare early in the play.
      if (live && r.engagedFor > 0.7 && this.playTime > 1.4) {
        const late = Math.max(0, this.playTime - 4.5) * 0.05;
        // Once the QB bails out of the pocket, rushers peel off to chase him.
        const bailed = Math.abs(qb.y - MID) > 7.5 || qb.x < this.dropSpot.x - 3;
        const odds = (POCKET.beatRate * clamp(1 + edge * 2, 0.4, 1.8) + late) * (helper ? 0.2 : 1) +
          (bailed ? POCKET.chaseRate : 0);
        if (Math.random() < odds * dt) return this.beatBlock(d, o, "power");
      }

      r.surgeTime -= dt;
      if (r.surgeTime <= 0) { r.surgeTime = rand(...POCKET.surgeTime); r.surgeGoal = rand(...POCKET.surge); }
      r.surge += (r.surgeGoal - r.surge) * Math.min(1, dt * 5);
      // A stalled rusher changes technique.
      if (!r.countered && r.engagedFor > 2.4) {
        r.countered = true;
        r.move = r.move === "bull" ? "swim" : "bull";
      }

      const move = MOVES[r.move];
      const strength = clamp(1 + edge, 0.55, 1.5) * POCKET.pushPace * this.pace;
      const wear = 1 + clamp((this.playTime - 1.5) * POCKET.wearRate, 0, 0.9);
      let push = move.push * strength * wear * r.surge;
      let rim = move.rim * strength * (0.6 + 0.4 * Math.max(0, r.surge));
      if (helper) { push *= POCKET.doubleTeam; rim *= POCKET.doubleTeam; }
      if (!live) { push *= 0.4; rim *= 0.3; }             // the ball is gone, effort eases

      let toQB = unit(qb.x - d.x, qb.y - d.y);
      // The pair cannot be driven through the quarterback.
      if (dist(d, qb) < 1.75) push = Math.min(push, 0);
      // Edge rushers get ridden around the pocket until they are past the QB.
      let px = -toQB.y, py = toQB.x;
      if (px > 0) { px = -px; py = -py; }
      if (d.x < qb.x - 0.8) rim = 0;
      if (r.edge && d.x < qb.x + 1.2) push *= 1.6;        // turning the corner
      const wiggle = r.move === "swim" ? Math.sin(r.engagedFor * 6) * 0.5 : 0;
      // Side-to-side work: start an attempt, slide, then see if he cleared the shoulder.
      let slideX = 0, slideY = 0;
      if (live && !r.work) {
        r.nextMove -= dt;
        if (r.nextMove <= 0 && dist(d, qb) > 2) this.startMove(d, o, edge, helper);
      }
      const work = live ? r.work : null;
      if (work) {
        work.left -= dt;
        const across = this.sideStep(toQB, work.side);
        const progress = 1 - Math.max(0, work.left) / work.time;
        // The gap opens quickly; a stopped move closes again as the blocker recovers.
        const goal = work.wins ? work.reach * progress : work.reach * Math.sin(Math.PI * progress);
        r.gap = goal;
        const speed = POCKET.moveSpeed * (1 - progress * 0.5);
        slideX = across.x * speed; slideY = across.y * speed;
        push *= 0.7;                                      // less drive while moving sideways
        if (work.left <= 0) {
          r.work = null; r.nextMove = rand(...POCKET.moveEvery);
          if (work.wins) return this.beatBlock(d, o, "around", work.side);
          r.gap = 0;
        }
      } else r.gap = 0;

      d.vx = toQB.x * push + px * rim + slideX;
      d.vy = toQB.y * push + py * rim + wiggle * r.side + slideY;
      d.x += d.vx * dt; d.y = clamp(d.y + d.vy * dt, 1, FIELD_W - 1);
      toQB = unit(qb.x - d.x, qb.y - d.y);

      // The blocker turns with his man and tries to stay between him and the QB.
      // While the rusher works a shoulder, the blocker trails by the size of the gap.
      const across = this.sideStep(toQB, r.work ? r.work.side : 1);
      const lag = unit(toQB.x * 0.95 - across.x * r.gap, toQB.y * 0.95 - across.y * r.gap);
      const tx = d.x + lag.x * 0.95, ty = d.y + lag.y * 0.95;
      const snap = Math.min(1, dt * 12);
      o.x += (tx - o.x) * snap; o.y += (ty - o.y) * snap;
      o.vx = d.vx; o.vy = d.vy;
      o.step += dt * 2.6; d.step += dt * 2.6;             // choppy footwork
    },

    // The rusher slips a shoulder. The blocker stays on his feet and chases,
    // and can lock back on if he gets in front again.
    beatBlock(d, o, kind, side) {
      const r = d.rush;
      d.engaged = null; d.immune = 1.0; d.boost = 0.9;
      r.beaten = true; r.turned = true;
      r.work = null; r.gap = 0;
      r.slip = { time: 0.45, side: side || (r.edge ? r.side : (d.y < o.y ? -1 : 1)) };
      o.beaten = 0;
    },

    // When the ball leaves the pocket, current blocks linger briefly in open-field rules.
    releasePocket() {
      for (const d of this.defense) {
        if (!d.engaged) continue;
        d.engageTime = rand(1.0, 2.2);
        d.engaged.mark = d;
      }
      for (const o of this.offense) o.helping = null;
      this.rb.protecting = false;
    }
  };

  Object.assign(window.FootballGame.prototype, methods);
  window.POCKET = POCKET;
})();
