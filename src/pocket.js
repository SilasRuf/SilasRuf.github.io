// The passing pocket: protection assignments, pass-rush moves, and blocking matchups.
// Active on pass plays while the quarterback still has the ball (and while it is in the air).
// These methods are added to FootballGame, so `this` is the game.
(() => {
  const { MID, FIELD_W, clamp, dist, rand, drive, seek } = window.FootballCore;

  // Everything that controls how the line play feels.
  const POCKET = {
    dropDepth: 7.4,          // yards behind the line where the QB sets up
    pressureBuild: 0.19,     // leverage a rusher gains per second just by working
    ratingWeight: 0.22,      // how much a talent mismatch matters
    repTime: [0.4, 0.75],    // seconds between hand-fighting "reps"
    repWin: [0.17, 0.36],     // leverage gained when the rusher wins a rep
    repLoss: [0.06, 0.15],   // leverage lost when the blocker resets
    doubleTeam: 0.3,         // rusher progress multiplier against two blockers
    stuntChance: 0.24,
    stuntMissChance: 0.28,   // chance the line is slow to sort out a stunt
    contact: 1.25            // yards at which a blocker can lock on
  };

  // Set points for LT, LG, C, RG, RT as [yards behind the line, yards from center].
  // Together they form the U around the quarterback.
  const SET_POINTS = [[4.8, -6.4], [2.7, -3.2], [2.1, 0], [2.7, 3.2], [4.8, 6.4]];

  // push = drive toward the QB, rim = travel around the pocket (both yd/s).
  const MOVES = {
    bull:  { label: "BULL RUSH", push: [0.3, 1.5],  rim: [0, 0] },
    speed: { label: "SPEED",     push: [0.15, 0.8], rim: [0.7, 2.1] },
    bend:  { label: "BEND",      push: [0.25, 1.0], rim: [0.5, 1.6] },
    swim:  { label: "SWIM",      push: [0.2, 1.1],  rim: [0, 0] }
  };

  const unit = (dx, dy) => { const l = Math.hypot(dx, dy) || 1; return { x: dx / l, y: dy / l }; };
  const lerp = (range, t) => range[0] + (range[1] - range[0]) * t;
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
      return this.ratings[key];
    },

    setupProtection() {
      const line = this.offense.slice(0, 5);
      const rushers = this.defense.filter(d => d.job === "rush");
      this.pocketRef = { x: this.qb.x, y: this.qb.y };
      this.dropSpot = { x: Math.max(-8.5, this.ballOn - POCKET.dropDepth), y: MID };
      this.dropback = { ...this.dropSpot };          // cleared once you move the QB
      this.pressure = 0;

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
      rb.protecting = rb.assignment === "check";
    },

    newRush(move, edge, side) {
      return { move, edge, side, lev: 0, rep: rand(0.3, 0.6), time: 0, turned: false, path: [], wait: 0, countered: false, burst: 0 };
    },

    // Two neighbors cross: one slants into the other's gap, the partner loops behind him.
    setupStunt(front, line) {
      const [first, second] = pick([[1, 2], [2, 1], [1, 0], [2, 3], [0, 1], [3, 2]]);
      const a = front[first], b = front[second], L = this.ballOn;
      a.rush.path = [{ x: L - 0.9, y: b.y + (a.y < b.y ? 0.5 : -0.5) }];
      a.rush.lev = 0.05;
      b.rush.wait = rand(0.35, 0.55);
      b.rush.path = [{ x: L + 0.7, y: (a.y + b.y) / 2 }, { x: L - 1.2, y: a.y + (a.y < b.y ? -0.4 : 0.4) }];
      // Interior and loop paths finish straight at the quarterback.
      a.rush.edge = b.rush.edge = false;
      a.rush.move = "swim"; b.rush.move = "bull";
      const blocker = line.find(o => o.mark === b);
      const missed = Math.random() < POCKET.stuntMissChance;
      if (blocker) blocker.confused = b.rush.wait + (missed ? rand(0.35, 0.65) : rand(-0.15, 0.05));
      this.stunt = { penetrator: a, looper: b, called: false };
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

      const blockers = this.offense.slice(0, 5);
      if (this.rb.protecting) this.updateBackProtection(blockers);
      for (const o of blockers) {
        o.blocking = true;
        o.confused = Math.max(0, (o.confused || 0) - dt);
        o.helping = null;
        if (o.mark && o.mark.engaged && o.mark.engaged !== o) o.mark = null;
        // A beaten blocker who cannot get back in front looks for other work.
        if (o.mark && !o.mark.engaged) {
          o.beaten = dist(o, qb) > dist(o.mark, qb) + 0.4 && o.mark.rush.time > 0.8 ? o.beaten + dt : 0;
          if (o.beaten > 0.7) { o.mark = null; o.beaten = 0; }
        }
      }

      if (live) this.pickUpFreeRushers(blockers);
      for (const o of blockers) {
        if (o.stun > 0) { drive(o, 0, 0, dt); continue; }
        if (o.mark && o.mark.engaged === o) continue;         // moved with the matchup below
        this.moveBlocker(o, dt);
      }

      for (const d of this.defense) {
        if (d.job !== "rush") continue;
        if (d.engaged) this.updateMatchup(d, d.engaged, dt, live);
        else if (live) this.moveRusher(d, dt);
      }
      if (live) this.makeContact(blockers);
      this.updatePressure();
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
          .sort((a, b) => b.rush.lev - a.rush.lev)[0];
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
        else {
          if (this.stunt?.looper === d && !this.stunt.called) { this.stunt.called = true; this.callout(d, "STUNT"); }
          return seek(d, spot.x, spot.y, dt, speed * 1.08, false);
        }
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
        d.rush.rep = rand(0.25, 0.5); d.rush.engagedFor = 0; d.rush.path = []; d.rush.wait = 0;
        // A second chance block starts with the rusher already winning.
        if (d.rush.beatCount) d.rush.lev = 0.5;
      }
    },

    // Blockers give ground to their set depth before locking on, which forms the U.
    isSet(o, d) {
      if (this.playTime > 1.1 || d.rush.beatCount) return true;
      const set = this.setPoint(o);
      return dist(d, this.qb) < dist(set, this.qb) + 1.1 || dist(o, set) < 0.8;
    },

    updateMatchup(d, o, dt, live) {
      const r = d.rush, qb = this.qb;
      const move = MOVES[r.move];
      const helper = this.offense.find(b => b.helping === d && dist(b, d) < 1.9);
      let toQB = unit(qb.x - d.x, qb.y - d.y);

      if (live) {
        r.engagedFor += dt;
        r.burst = Math.max(0, r.burst - dt);
        const edge = (this.rating(d) - this.rating(o) * (o.pos === "OL" ? 1 : 0.75)) * POCKET.ratingWeight;
        const help = helper ? POCKET.doubleTeam : 1;
        // Nobody holds forever: pressure builds faster the longer the QB waits.
        const fatigue = Math.max(0, this.playTime - 3.5) * 0.07;
        r.lev += (POCKET.pressureBuild + edge + fatigue) * help * dt - (helper ? 0.08 * dt : 0);
        r.rep -= dt;
        if (r.rep <= 0) {
          r.rep = rand(...POCKET.repTime);
          const roll = Math.random() + edge;
          if (roll > 0.6) {
            r.lev += rand(...POCKET.repWin) * help; r.burst = 0.22;
            if (r.move === "swim") r.side = -r.side;
          } else if (roll < 0.27) r.lev -= rand(...POCKET.repLoss);
        }
        r.lev = Math.max(0, r.lev);
        // Stalled rushers change it up: speed turns to power, power turns to finesse.
        if (!r.countered && r.engagedFor > 1.9 && r.lev < 0.45) {
          r.countered = true;
          r.move = r.move === "bull" ? "swim" : "bull";
        }
        if (r.lev >= 1) return this.shedBlock(d, o, toQB);

        const current = MOVES[r.move], t = clamp(r.lev, 0, 1);
        let push = lerp(current.push, t) + (r.burst > 0 ? 1.1 : 0);
        let rim = lerp(current.rim, t);
        if (helper) { push *= 0.35; rim *= 0.35; }
        // The pair cannot be driven through the quarterback.
        if (dist(d, qb) < 2.0) push = 0;
        // Edge rushers circle the pocket until they are level with the QB.
        let px = -toQB.y, py = toQB.x;
        if (px > 0) { px = -px; py = -py; }
        if (d.x < qb.x + 0.3) rim = 0;
        const wiggle = r.move === "swim" ? Math.sin(r.engagedFor * 7) * 0.9 : 0;
        const vx = toQB.x * push + px * rim, vy = toQB.y * push + py * rim + wiggle * r.side;
        d.vx = vx; d.vy = vy;
        d.x += vx * dt; d.y = clamp(d.y + vy * dt, 1, FIELD_W - 1);
        toQB = unit(qb.x - d.x, qb.y - d.y);
      } else { d.vx = d.vy = 0; }

      // The blocker turns with his man and keeps his body between him and the QB.
      const tx = d.x + toQB.x * 0.95, ty = d.y + toQB.y * 0.95;
      const snap = Math.min(1, dt * 12);
      const mx = (tx - o.x) * snap, my = (ty - o.y) * snap;
      o.x += mx; o.y += my;
      o.vx = d.vx; o.vy = d.vy;
      o.step += dt * 2.6; d.step += dt * 2.6;             // choppy footwork
    },

    shedBlock(d, o, toQB) {
      const r = d.rush;
      this.callout(d, MOVES[r.move].label);
      d.engaged = null; d.immune = 0.75; d.boost = 0.7;
      r.beatCount = (r.beatCount || 0) + 1; r.lev = 0.5; r.turned = true;
      o.stun = o.pos === "OL" ? 0.5 : 0.8; o.beaten = 0; o.vx = o.vy = 0;
      // Slip past one shoulder of the blocker.
      const side = r.edge ? r.side : (d.y < o.y ? -1 : 1);
      d.x += toQB.x * 0.55; d.y += toQB.y * 0.55 + side * 0.8;
      d.vx = toQB.x * d.speed * 0.8; d.vy = toQB.y * d.speed * 0.8;
    },

    // 0 = clean pocket, 1 = a defender is on top of the quarterback.
    updatePressure() {
      let worst = 0;
      for (const d of this.defense) {
        if (d.job !== "rush") continue;
        const gap = dist(d, this.qb);
        const value = d.engaged
          ? clamp(d.rush.lev, 0, 1) * clamp(1 - (gap - 2) / 6, 0, 1)
          : clamp(1 - (gap - 1.5) / 5.5, 0, 1);
        worst = Math.max(worst, value);
      }
      this.pressure = worst;
    },

    callout(player, text) { this.callouts.push({ player, text, time: 0.9 }); },

    // When the ball leaves the pocket, current blocks linger briefly in open-field rules.
    releasePocket() {
      for (const d of this.defense) {
        if (!d.engaged) continue;
        d.engageTime = rand(0.25, 0.9);
        d.engaged.mark = d;
      }
      for (const o of this.offense) o.helping = null;
      this.rb.protecting = false;
    }
  };

  Object.assign(window.FootballGame.prototype, methods);
  window.POCKET = POCKET;
})();
