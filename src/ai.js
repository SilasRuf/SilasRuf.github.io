// Football AI: adaptive defense, individual defender skill, and a play-by-play CPU offense.
// Methods are added to FootballGame (like pocket.js), so `this` is the game.
(() => {
  const { MID, FIELD_W, clamp, dist, rand, TUNING } = window.FootballCore;
  const pick = list => list[Math.floor(Math.random() * list.length)];
  const chance = p => Math.random() < p;
  const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const ORD = ["1ST", "2ND", "3RD", "4TH"];

  // ---- Tuning: change these to make the AI easier or harder ----
  const AI = {
    maxAdapt: 0.7,       // 0 = defense never adjusts, 1 = full strength. Capped so it is never unbeatable.
    sampleMin: 2,        // plays of film before the defense starts to key on anything
    sampleFull: 10,      // plays of film for full confidence
    memory: 0.9,         // film decay per snap (lower = forgets faster)
    mixup: 0.25,         // chance a defense deliberately ignores what it has seen
    burnDecay: 0.88      // how fast "we got burned doing that" fades
  };

  // ---- Team identities (one offense and one defense are rolled per game) ----
  // The four offensive systems (the same ones in your playbook). `w` multiplies how often each call is picked:
  //   inside/outside/draw/sneak = runs, qbrun = designed QB runs, quick/mid/deep = dropback throws,
  //   pa = play-action, screen = screens.
  const OFF = {
    "SHANAHAN / McVAY": { pass: 0.54, deep: 0.18, run: 1.06, line: 1.04, qb: 1.04, aggr: 0.45,
      w: { outside: 1.6, inside: 1.1, pa: 2.8, screen: 1.1, draw: 0.6, qbrun: 0.2, deep: 0.9 },
      note: "outside zone, motion, bootlegs and crossers off play-action" },
    "REID / SPREAD WEST COAST": { pass: 0.60, deep: 0.13, run: 0.96, line: 0.98, qb: 1.14, aggr: 0.5,
      w: { quick: 1.25, screen: 2.0, mid: 1.15, draw: 1.2, pa: 0.9, qbrun: 0.5, outside: 0.8 },
      note: "spread spacing, RPOs, screens and layered throws" },
    "CONCEPT-DRIVEN / MULTIPLE": { pass: 0.54, deep: 0.18, run: 1.03, line: 1.06, qb: 1.06, aggr: 0.4,
      w: { inside: 1.35, mid: 1.2, pa: 1.7, screen: 1.0, draw: 0.9, qbrun: 0.2, outside: 0.8 },
      note: "personnel mismatches, duo and counter, play-action shots" },
    "QB-CENTRIC OPTION & POWER": { pass: 0.44, deep: 0.24, run: 1.12, line: 1.04, qb: 0.98, aggr: 0.75,
      w: { qbrun: 3.4, sneak: 1.4, inside: 1.15, pa: 1.4, deep: 1.3, quick: 0.8, screen: 0.5, mid: 0.9 },
      note: "the QB runs, power runs set up vertical shots" }
  };
  // The four macro defensive systems. Each one is a different mix of alignment, pass-rush design and coverage:
  //   blitz/man/shell2 = base odds of sending extra rushers / playing man / showing two safeties high
  //   sim   = share of blitzes that are "simulated" (a lineman drops into coverage so only four rush)
  //   rush  = pass-rush strength of the defensive line, stuff = extra odds a run is stopped in the backfield
  //   maxBlitz = ceiling on blitz odds, extraRush = may send 2-3 extra rushers
  const DEF = {
    "VIC FANGIO TWO-HIGH / QUARTERS": { blitz: 0.05, man: 0.10, shell2: 0.85, iq: 1.05, stuff: -0.02, maxBlitz: 0.15,
      note: "two safeties high, disguises Cover 4 / 6 / 3, rushes four" },
    "MACDONALD / RAVENS SIMULATED PRESSURE & DISGUISE": { blitz: 0.42, man: 0.30, shell2: 0.45, iq: 1.10, sim: 1, maxBlitz: 0.55,
      note: "shows blitz, rushes four, drops a lineman into coverage" },
    "CHAOS / AGGRESSIVE PRESSURE": { blitz: 0.40, man: 0.55, shell2: 0.20, iq: 0.95, extraRush: true, maxBlitz: 0.55,
      note: "heavy blitzing, zero looks, overload pressure" },
    "SINGLE-HIGH / ATTACKING 4-3 FRONT": { blitz: 0.05, man: 0.50, shell2: 0.0, shellMax: 0.15, iq: 1.0, rush: 1.15, stuff: 0.06, maxBlitz: 0.12,
      note: "one-gap penetration, single-high Cover 1 / Cover 3" }
  };

  const newScout = () => ({ w: {}, total: 0, throws: 0, hold: 2.2, burn: { box: 0, deep: 0, short: 0, role: 0 }, recent: [] });

  const methods = {
    initAI() {
      const offName = pick(Object.keys(OFF)); let defName = pick(Object.keys(DEF));
      let def = DEF[defName];
      // Chaos defenses come in two flavors: man-heavy (Spagnuolo-style) or disguised zone with some drops (Flores-style).
      if (defName === "CHAOS / AGGRESSIVE PRESSURE") {
        const man = chance(0.5);
        def = man ? { ...def, man: 0.72, shell2: 0.1 } : { ...def, man: 0.25, shell2: 0.35, sim: 0.3 };
        defName = man ? "CHAOS / AGGRESSIVE PRESSURE (SPAGNUOLO)" : "CHAOS / AGGRESSIVE PRESSURE (FLORES)";
      }
      this.oppTeam = { offName, defName, off: OFF[offName], def, homeDef: rand(0.94, 1.06) };
      this.scout = newScout();
      this.opp = { mem: {}, plan: null, stall: 0, drives: 0 };
      this.defCall = { adj: { active: [], label: "" } };
    },

    // ================= SCOUTING (what the defense has seen you do) =================
    scoutSnap() {
      const s = this.scout;
      for (const k in s.w) s.w[k] *= AI.memory;
      s.total *= AI.memory; s.throws *= AI.memory;
      for (const k in s.burn) s.burn[k] *= AI.burnDecay;
      const add = (k, v = 1) => { s.w[k] = (s.w[k] || 0) + v; };
      add(this.play.type); add("p:" + this.play.name); s.total += 1;
      s.recent.push(this.play.name); if (s.recent.length > 4) s.recent.shift();
      this.playScout = { type: this.play.type, name: this.play.name, depth: null };
    },

    scoutThrow() {
      const s = this.scout, p = this.pass;
      const rec = p.hawks[0] || this.receivers.reduce((a, b) => dist(a, { x: p.tx, y: p.ty }) < dist(b, { x: p.tx, y: p.ty }) ? a : b);
      const depth = p.tx - this.ballOn;
      const add = (k, v = 1) => { s.w[k] = (s.w[k] || 0) + v; };
      add(depth >= 14 ? "deep" : depth >= 7 ? "mid" : "short"); add("r:" + rec.role); add("rt:" + rec.assignment);
      add(p.ty < MID ? "left" : "right"); s.throws += 1;
      s.hold = s.hold * 0.7 + this.playTime * 0.3;
      this.playScout.depth = depth; this.playScout.role = rec.role;
      for (const o of this.offense) o.tDelay = rand(0.2, 0.5);        // receivers don't all react at once
    },

    // Called when a play ends. Tracks whether the defense's own adjustments got burned.
    scoutResult(gain, turnover = false) {
      const s = this.scout, a = this.defCall.adj, ps = this.playScout || {};
      if (turnover || gain < 8) return;
      const big = gain >= 20 ? 1 : 0.6;
      if (a.box && (ps.depth >= 10)) s.burn.box += big;
      if (a.deep && (ps.type === "run" || ps.depth < 8)) s.burn.deep += big;
      if (a.jam && ps.depth >= 14) s.burn.short += big;
      if (a.role && ps.role && ps.role !== a.role) s.burn.role += big;
    },

    // ================= ADAPTIVE DEFENSE =================
    // Chosen before the snap from the situation and what the offense has shown.
    callDefense() {
      const s = this.scout, w = s.w, prof = this.oppTeam.def;
      const toGo = Math.max(1, this.firstDownAt - this.ballOn), ytg = 100 - this.ballOn;
      const lead = this.awayScore - this.score;
      const late = this.quarter === 4 || (this.quarter === 2 && this.clock < 45);
      let man = prof.man, blitz = prof.blitz, shell2 = prof.shell2;
      // Situation
      if (toGo >= 8 && this.down >= 3) { blitz += 0.08; shell2 += 0.2; man -= 0.15; }
      if (toGo <= 2) { man += 0.2; shell2 -= 0.25; }
      if (ytg <= 12) { man += 0.15; shell2 -= 0.2; }
      if (late && lead >= 8) { blitz *= 0.4; shell2 += 0.35; man -= 0.2; }      // prevent
      if (late && lead < 0) blitz += 0.06;

      // Film study
      const adj = { box: 0, deep: 0, jam: 0, role: null, roleAmt: 0, keyPlay: null, strength: 0, active: [], label: "" };
      const conf = clamp((s.total - AI.sampleMin) / (AI.sampleFull - AI.sampleMin), 0, 1);
      const eff = (k) => conf * AI.maxAdapt * prof.iq * (1 - clamp(s.burn[k], 0, 1.5) / 1.5 * 0.85);
      if (conf > 0 && !chance(AI.mixup)) {
        const runShare = (w.run || 0) / Math.max(1, s.total), th = Math.max(1, s.throws);
        if (runShare > 0.5) adj.box = eff("box") * clamp((runShare - 0.42) / 0.35, 0, 1);
        if (s.throws >= 3) {
          const deep = (w.deep || 0) / th, short = (w.short || 0) / th;
          if (deep > 0.28) adj.deep = eff("deep") * clamp((deep - 0.2) / 0.4, 0, 1);
          if (short > 0.5) adj.jam = eff("short") * clamp((short - 0.42) / 0.4, 0, 1);
          for (const r of ["X", "H", "Y", "Z", "RB"]) {
            const share = (w["r:" + r] || 0) / th;
            if (share > 0.36 && share > adj.roleAmt) { adj.role = r; adj.roleAmt = eff("role") * clamp((share - 0.3) / 0.35, 0, 1); }
          }
          // Long hold times invite pressure; quick throws make a blitz risky.
          blitz += clamp((s.hold - 2.4) * 0.1, -0.06, 0.1) * conf;
        }
        const last = s.recent.slice(-3);
        if (last.length >= 2 && last.every(n => n === last[last.length - 1])) adj.keyPlay = last[last.length - 1];  // repeated the same play
        if (adj.keyPlay) adj.strength = conf * AI.maxAdapt * prof.iq;
      }
      if (adj.deep > 0.2) { shell2 += adj.deep * 0.5; man -= adj.deep * 0.2; }
      if (adj.jam > 0.2) { man += adj.jam * 0.25; blitz -= adj.jam * 0.1; }        // blitzing into quick throws backfires
      if (adj.box > 0.2) man += adj.box * 0.15;

      this.coverage = chance(clamp(man, 0.08, 0.9)) ? "man" : "zone";
      const nBlitz = chance(clamp(blitz, 0.02, prof.maxBlitz || 0.36))
        ? (prof.sim === 1 ? 1 : chance((prof.extraRush ? 0.4 : 0.18) + (s.hold > 2.8 ? 0.15 : 0)) ? (prof.extraRush && chance(0.3) ? 3 : 2) : 1) : 0;
      this.blitz = nBlitz > 0;
      adj.shell2 = chance(clamp(shell2, prof.shellMax === undefined ? 0.05 : 0, prof.shellMax ?? 0.9));
      adj.sim = nBlitz > 0 && chance(prof.sim || 0);
      adj.nBlitz = nBlitz;
      for (const k of ["box", "deep", "jam"]) if (adj[k] > 0.15) adj.active.push(k);
      if (adj.role) adj.active.push("role");
      const lbl = [];
      if (adj.box > 0.15) lbl.push("stacking the box");
      if (adj.deep > 0.15) lbl.push("safeties sinking");
      if (adj.jam > 0.15) lbl.push("tight underneath");
      if (adj.role && adj.roleAmt > 0.15) lbl.push(`bracketing ${adj.role}`);
      if (adj.keyPlay) lbl.push("sitting on your play");
      if (nBlitz) lbl.push("blitz look");
      adj.label = lbl.join(", ");
      this.defCall = { adj };
    },

    // Individual defender skill, rolled once per game per jersey like pass-rush ratings.
    skillOf(d) {
      const key = "sk:" + d.num;
      if (!this.ratings[key]) {
        const base = d.pos === "CB" || d.pos === "S" ? 1 : 0.95;
        this.ratings[key] = {
          aware: clamp(rand(0.72, 1.2) * base, 0.6, 1.25),   // reads routes, reacts to the ball and runner
          tackle: rand(0.78, 1.2),                          // finishes tackles
          ball: rand(0.8, 1.25),                            // plays the ball in the air
          speed: rand(0.96, 1.04)
        };
      }
      return this.ratings[key];
    },

    // Runs at the end of buildFormation: positions defenders from the call.
    applyDefenseCall() {
      const a = this.defCall.adj, los = this.ballOn, cap = x => Math.min(x, 109);
      const [dl0, dl1, dl2, dl3, will, mike, cb1, cb2, nickel, ss, fs] = this.defense;
      const prof = this.oppTeam.def;
      const [x, h, te, z] = this.receivers;
      for (const d of this.defense) { d.sk = this.skillOf(d); d.speed *= d.sk.speed; d.recog = 0; d.hip = 0; d.err = null; d.lock = null; }
      const man = this.coverage === "man";
      // Sim-pressure teams show the blitz look every snap: linebackers creep to the line before dropping or rushing.
      if (prof.sim) { will.x = cap(los + 2.4); mike.x = cap(los + 2.4); }

      // Run defense: strong safety and linebackers come down.
      if (a.box > 0) {
        ss.x = cap(los + 7.5 - 3.2 * a.box); will.x = cap(los + 4.8 - 0.7 * a.box); mike.x = cap(los + 4.8 - 0.7 * a.box);
        if (ss.zone) ss.zone.x = cap(los + 6 - 2 * a.box);
        if (ss.job === "man") ss.cushion = Math.max(1, ss.cushion - 1.5 * a.box);
      }
      // Pass defense: safeties drop, corners play off.
      if (a.deep > 0) {
        ss.x = cap(ss.x + 3 * a.deep); fs.x = cap(fs.x + 3 * a.deep);
        for (const d of [cb1, cb2]) { if (d.job === "man") d.cushion += 2 * a.deep; else if (d.zone) d.zone.x = cap(d.zone.x + 2 * a.deep); }
      }
      // Two-high shell: both safeties split the deep field.
      if (a.shell2 && !man) {
        fs.zone = { x: cap(los + 16), y: MID - 11, deep: true }; ss.zone = { x: cap(los + 15), y: MID + 11, deep: true };
      }
      // Quick throws: press and sit on short routes.
      if (a.jam > 0) {
        for (const d of [cb1, cb2, nickel]) if (d.job === "man") d.cushion = Math.max(0.8, d.cushion - 2 * a.jam);
        if (!man) { will.zone.x = cap(los + 5.5); mike.zone.x = cap(los + 5.5); }
      }
      // Bracket the favorite target: a safety shades over the top, or a zone defender locks on.
      if (a.role && a.roleAmt > 0.15) {
        const t = { X: x, H: h, Y: te, Z: z, RB: this.rb }[a.role];
        if (man && fs.job === "zone") fs.zone.y = clamp(t.y * 0.6 + MID * 0.4, 4, FIELD_W - 4);
        else if (!man) {
          const near = [nickel, ss, will, mike, cb1, cb2].filter(d => d.job === "zone").sort((p, q) => dist(p, t) - dist(q, t))[0];
          if (near) near.lock = t;
        }
      }
      // Blitzers (never the deep safety).
      const pool = [mike, will, nickel, ss].sort(() => Math.random() - 0.5);
      for (let i = 0; i < a.nBlitz; i++) { const b = pool[i]; if (b) { b.job = "rush"; b.lock = null; } }
      // Simulated pressure: a lineman peels off into a hook zone so the rush is still four.
      if (a.sim) {
        const dropper = [dl1, dl2][Math.floor(Math.random() * 2)];
        dropper.job = "zone"; dropper.zone = { x: cap(los + 6), y: clamp(dropper.y + (dropper.y < MID ? 3 : -3), 8, FIELD_W - 8), deep: false };
        dropper.speed *= 0.9;
      }
      this.blitz = a.nBlitz > 0;

      // Film study on this exact play: defenders recognize the routes they have seen.
      const keyed = a.keyPlay && this.play.name === a.keyPlay;
      for (const d of this.defense) {
        if (d.job === "rush") continue;
        d.recog = (keyed ? 0.35 + a.strength * 0.4 : 0) + (a.role ? 0.1 : 0);
      }
    },


    // ================= THE WHOLE FIELD REACTS TO A THROW =================
    // After a short delay, receivers who are not the target stop running routes and go block
    // the defenders closing on the catch. Linemen who are free climb upfield to help.
    updateThrowReaction(dt) {
      const p = this.pass, spot = { x: p.tx, y: p.ty }, taken = new Set();
      const jobs = this.receivers.filter(r => r !== this.qb && !p.hawks.includes(r) && !r.protecting && r.stun <= 0);
      // On a screen the released linemen get out in front of the catch too.
      if (this.play.screen) for (const o of this.offense.slice(0, 5)) if (o.released && o.stun <= 0) jobs.push(o);
      // Closest threats to the catch point first.
      const threats = this.defense.filter(d => d.stun <= 0 && d.immune <= 0 && d.job !== "rush" && dist(d, spot) < 20)
        .sort((a, b) => dist(a, spot) - dist(b, spot));
      for (const o of jobs) {
        if (p.t < (o.tDelay || 0)) continue;                        // still finishing the route
        let best = null, bs = 1e9;
        for (const d of threats) {
          if (taken.has(d) || (d.engaged && d.engaged !== o)) continue;
          const sc = dist(d, spot) + dist(o, d) * 0.7;
          if (dist(o, d) < 18 && sc < bs) { best = d; bs = sc; }
        }
        if (!best) continue;
        taken.add(best); o.mark = best; o.blocking = true;
        // Stand between the defender and the ball, then lock on.
        const fx = spot.x - best.x, fy = spot.y - best.y, fl = Math.hypot(fx, fy) || 1;
        window.FootballCore.seek(o, best.x + fx / fl * 0.8, best.y + fy / fl * 0.8, dt, o.speed, false);
        if (dist(o, best) < 1.35 && best.engaged !== o) { best.engaged = o; best.engageTime = rand(0.7, 1.9); }
      }
      for (const d of this.defense) {                                // blocks get shed eventually
        const o = d.engaged;
        if (!o || d.job === "rush") continue;
        if (!o.blocking || o.mark !== d || dist(o, d) > 2) { d.engaged = null; continue; }
        d.engageTime -= dt;
        if (d.engageTime <= 0) { d.engaged = null; d.immune = 1.0; o.stun = 0.7; o.mark = null; o.vx = o.vy = 0; }
      }
    },

    // Defenders who can't get to the ball still rally toward where it will come down.
    converge(d, dt) {
      const p = this.pass, aware = d.sk ? d.sk.aware : 1;
      const deepZone = d.job === "zone" && d.zone && d.zone.deep;
      const tx = deepZone ? Math.max(p.tx - 0.5, d.x - 1) : p.tx + 1.5;   // deep defenders keep their depth
      window.FootballCore.seek(d, tx, p.ty, dt, d.speed * clamp(0.7 + aware * 0.2, 0.8, 0.95), false);
    },

    // ================= INDIVIDUAL REACTIONS =================
    reactScale(d) { return clamp(1.45 - (d.sk ? d.sk.aware : 1) * 0.5, 0.75, 1.2); },

    // Man coverage: trail the receiver, anticipate breaks, and hesitate when beaten at the break.
    manAim(d, m) {
      const aware = d.sk.aware, route = m.route;
      if (route && !m.drill) {
        if (d.lastIdx !== undefined && route.index > d.lastIdx) {
          const known = d.recog > 0.4 ? 0.1 : 1;
          d.hip = rand(0.05, 0.22) * clamp(1.5 - aware, 0.2, 1) * known;     // hip-turn delay on the break
        }
        d.lastIdx = route.index;
      }
      const look = 0.1 + clamp(aware * 0.28 + d.recog * 0.4, 0, 0.55);
      const pr = route && !m.drill ? this.predict(m, look) : { x: m.x + m.vx * 0.12, y: m.y + m.vy * 0.1 };
      return pr;
    },

    // Pursuit: lead the runner, hold outside leverage, and make human mistakes.
    pursue(d, runner, dt) {
      const speed = d.speed * TUNING.pursuitSpeed, aware = d.sk.aware;
      if (!d.err || d.err.t <= 0) d.err = { t: rand(0.3, 0.6), x: gauss() * (1.3 - aware) * 0.9, y: gauss() * (1.3 - aware) * 0.9 };
      d.err.t -= dt;
      let t = 0.1;
      for (; t < 2.5; t += 0.1)
        if (Math.hypot(runner.x + runner.vx * t - d.x, runner.y + runner.vy * t - d.y) <= speed * t) break;
      t = clamp(t, 0, 2.2) * clamp(0.5 + aware * 0.5, 0.6, 1.1);          // low awareness: aims near where he is
      let tx = runner.x + runner.vx * t + d.err.x, ty = runner.y + runner.vy * t + d.err.y;
      // Defenders ahead of the runner keep leverage toward the sideline they are on.
      if (d.x > runner.x + 1 && dist(d, runner) < 6) ty += Math.sign(d.y - runner.y || 1) * 0.45;
      this.seekTo(d, clamp(tx, -1, 112), clamp(ty, 0, FIELD_W), dt, speed);
    },

    seekTo(d, tx, ty, dt, speed) { window.FootballCore.seek(d, tx, ty, dt, speed, false); },

    // Whiffs depend on the tackler and on the runner cutting across his angle.
    tackleMiss(d, c, base) {
      const sp = Math.hypot(c.vx, c.vy) || 1, cut = Math.abs(c.vy) / sp;
      const behind = d.x < c.x - 0.3 ? 0.04 : 0;                        // arm tackle from behind
      return clamp(base * (1.55 - d.sk.tackle) + cut * 0.08 + behind, 0.02, 0.7);
    },

    // ================= CPU OFFENSE (the away team's drives, play by play) =================
    simOpponentDrive(start, intro = "") {
      const T = this.oppTeam, o = T.off, mem = this.opp.mem;
      const timeLeft = this.clock + (this.quarter === 1 || this.quarter === 3 ? 120 : 0);
      let x = start, down = 1, firstAt = Math.min(100, x + 10), t = 0, pts = 0, title = "", userStart = 25, firsts = 0, sacks = 0;
      const log = [], notes = [];
      const yardText = v => v <= 50 ? `OWN ${v}` : `OPP ${100 - v}`;
      for (let n = 0; n < 24 && !title; n++) {
        if (t >= timeLeft) { title = "TIME EXPIRES"; break; }
        const left = timeLeft - t, toGo = Math.max(1, firstAt - x), ytg = 100 - x;
        const diff = this.awayScore + pts - this.score;
        const half = this.quarter === 2 || this.quarter === 4;
        const sit = { down, toGo, x, ytg, diff, left, half, hurry: half && ((this.quarter === 4 && diff < 0 && left < 100) || left < 40),
                      kill: this.quarter === 4 && diff > 0 && left < 100 };
        const tag = `${ORD[down - 1]} & ${toGo >= ytg ? "GOAL" : toGo}`;
        if (down === 4) {
          const act = this.oppFourth(sit);
          if (act === "fg") {
            const d = ytg + 17, good = chance(clamp(1.02 - (d - 20) * 0.0125, 0.12, 0.97));
            t += 4; log.push(`${tag}: ${d}-yd field goal ${good ? "GOOD" : "no good"}`);
            if (good) { pts += 3; title = "FIELD GOAL"; userStart = 25; } else { title = "MISSED FG"; userStart = clamp(107 - x, 20, 99); }
            break;
          }
          if (act === "punt") {
            const net = Math.round(rand(35, 48)), land = x + net;
            t += 6; log.push(`${tag}: punt, ${net} yds`); title = "PUNT"; userStart = land >= 100 ? 20 : 100 - land; break;
          }
        }
        // QB reads the defense, then picks the play.
        const look = this.homeLook(sit);
        let call = this.oppCall(sit, null), read = false;
        if (chance(clamp(0.3 + 0.45 * o.qb * (look.disguise ? 0.65 : 1), 0.2, 0.85))) { call = this.oppCall(sit, look); read = true; }
        const r = this.oppPlay(call, look, sit, read);
        t += r.sec;
        this.oppRecord(call, r);
        sacks += r.sack ? 1 : 0;
        log.push(`${tag} ${yardText(x)}: ${r.text}`);
        if (r.turnover) { title = "TURNOVER"; userStart = clamp(100 - (x + (r.spotDepth || 0)) + 5, 3, 97); if (x + (r.spotDepth || 0) >= 100) userStart = 20; break; }
        x = Math.round(x + r.yds);
        if (x >= 100) { pts += 6; title = "TOUCHDOWN"; break; }
        if (x <= 0) { pts += 0; this.awayScore += 0; this.score += 2; title = "SAFETY"; userStart = 35; log.push("Tackled in the end zone. HOME +2"); break; }
        if (x >= firstAt) { down = 1; firstAt = Math.min(100, x + 10); firsts++; }
        else if (++down > 4) { title = "TURNOVER ON DOWNS"; userStart = clamp(100 - x, 1, 99); break; }
      }
      if (!title) title = "TIME EXPIRES";
      if (title === "TOUCHDOWN") {
        const d = this.awayScore + pts - this.score;
        if ([-2, -5].includes(d) && chance(0.7) || (this.quarter === 4 && d === -1)) { const ok = chance(0.48); pts += ok ? 2 : 0; log.push(`Two-point try ${ok ? "good" : "fails"}`); }
        else { const ok = chance(0.95); pts += ok ? 1 : 0; }
        userStart = 25;
      }
      // Halftime/stall adjustments for the CPU offense.
      this.opp.drives++;
      const stalled = (title === "PUNT" || title === "TURNOVER" || title === "TURNOVER ON DOWNS" || title === "MISSED FG") && firsts <= 1;
      this.opp.stall = stalled ? this.opp.stall + 1 : 0;
      const adj = this.oppAdjust(sacks);
      if (adj) notes.push(adj);
      this.awayScore += pts;
      const used = Math.min(Math.round(t), timeLeft);
      this.tickClock(used);
      const display = title === "SAFETY" ? "SAFETY" : title;
      this.drive = { intro, title: display, points: title === "SAFETY" ? 0 : pts, start, used, userStart, plays: log.slice(-6), plan: notes[0] || (this.opp.plan ? this.opp.plan.name : ""),
                     team: `${T.offName}` };
      this.state = "drive"; this.stateTime = 0;
      this.message = `AWAY drive: ${display}${pts ? ` +${pts}` : ""}.`;
    },

    oppFourth(s) {
      const o = this.oppTeam.off, fgD = s.ytg + 17, inRange = fgD <= 55;
      const desperate = (this.quarter === 4 && s.diff < 0 && s.left < 130 && (s.diff < -3 || !inRange)) || (s.half && s.left < 12 && !inRange && this.quarter === 4);
      if (s.half && s.left < 10 && inRange && this.quarter === 2) return "fg";
      if (desperate && s.toGo <= 8) return "go";
      if (desperate && s.toGo > 8) return "go";
      if (s.toGo <= 2 && s.x >= 40 && chance(o.aggr * 0.8)) return "go";
      if (s.toGo <= 1 && s.x >= 30 && chance(o.aggr * 0.5)) return "go";
      if (s.ytg <= 3 && chance(o.aggr * 0.6)) return "go";
      if (inRange) return "fg";
      if (s.x >= 55 && s.toGo <= 3 && chance(o.aggr * 0.5)) return "go";
      return "punt";
    },

    // What the user's defense shows the CPU quarterback before the snap.
    homeLook(s) {
      const mem = this.opp.mem, runRate = (mem.inside?.n || 0) + (mem.outside?.n || 0) + (mem.draw?.n || 0) + (mem.qbrun?.n || 0), passRate = (mem.quick?.n || 0) + (mem.mid?.n || 0) + (mem.deep?.n || 0) + (mem.pa?.n || 0);
      const passHeavy = passRate > runRate * 1.5 && passRate > 3;
      let blitz = 0.13 + (s.toGo >= 8 && s.down >= 3 ? 0.1 : 0);
      let box = s.toGo <= 2 ? 8 : passHeavy ? 6 : 7;
      if (s.diff > 7 && s.hurry) blitz *= 0.4;
      return { blitz: chance(blitz), box: box + (chance(0.15) ? 1 : 0), shell: chance(passHeavy ? 0.6 : 0.4) ? 2 : 1, man: chance(0.45), disguise: chance(0.3), D: this.oppTeam.homeDef };
    },

    // Play selection: down, distance, field position, score, clock, team identity, and what's working.
    oppCall(s, look) {
      const o = this.oppTeam.off, p = o.pass, d = o.deep;
      const w = { sneak: 0, inside: (1 - p) * 0.5, outside: (1 - p) * 0.27, draw: (1 - p) * 0.13 + 0.02, qbrun: (1 - p) * 0.1,
                  quick: p * (1 - d) * 0.42, mid: p * (1 - d) * 0.3, pa: p * (1 - d) * 0.15, screen: p * (1 - d) * 0.13 + 0.01, deep: p * d };
      for (const k in o.w) w[k] *= o.w[k];     // this offense's identity
      const run = k => { w.inside *= k; w.outside *= k; w.draw *= k; w.sneak *= k; w.qbrun *= k; }, pass = k => { w.quick *= k; w.mid *= k; w.deep *= k; w.screen *= k; w.pa *= k; };
      if (s.down === 1) run(1.15);
      if (s.toGo <= 2) { w.sneak = (0.2 + (s.toGo <= 1 ? 0.2 : 0)) * (o.w.sneak || 1); run(1.3); w.deep *= 0.3; w.pa *= 1.4; }
      if (s.down >= 2 && s.toGo >= 8) { run(0.35); w.draw *= 1.8; pass(1.7); w.deep *= 1.1; }
      else if (s.toGo >= 5 && s.down >= 3) { run(0.6); pass(1.4); }
      if (s.ytg <= 12) { w.deep *= 0.2; w.mid *= 0.8; w.pa *= 1.1; }
      if (s.ytg <= 3) { run(1.6); pass(0.6); }
      if (s.x <= 8) { run(1.3); w.deep *= 0.3; }
      if (s.hurry) { run(0.3); w.draw = w.inside = w.qbrun = 0.0; pass(1.7); w.deep *= 1.4; w.quick *= 1.3; w.pa *= 0.4; }
      if (s.kill) { run(2.0); pass(0.45); w.deep *= 0.2; }
      else if (s.diff <= -9 && s.left < 400) { pass(1.4); run(0.7); }
      if (s.left < 6 && s.half) { for (const k in w) w[k] = 0; w.deep = 1; }
      const plan = this.opp.plan; if (plan) for (const k in plan.mods) w[k] *= plan.mods[k];
      // Adapt to what is actually working this game.
      for (const k in w) {
        const m = this.opp.mem[k], E = { sneak: 3, inside: 4.1, outside: 4.4, draw: 4.2, qbrun: 5.2, quick: 5.2, mid: 7.2, pa: 8, screen: 5, deep: 8.5 }[k];
        if (m && m.n >= 2.5) w[k] *= clamp(1 + (m.y / m.n - E) / E * 0.8, 0.55, 1.5);
      }
      // A quarterback who reads the defense steers toward the weak spot.
      if (look) {
        if (look.blitz) { w.screen *= 2.4; w.quick *= 1.6; w.draw *= 1.6; w.deep *= 0.55; w.mid *= 0.8; w.pa *= 0.7; w.qbrun *= 1.3; }
        if (look.box >= 8) { run(0.6); pass(1.4); w.pa *= 1.2; }
        else if (look.box <= 6) { run(1.4); }
        if (look.shell === 2) { w.deep *= 0.75; w.outside *= 1.2; w.mid *= 0.9; w.quick *= 1.1; } else { w.deep *= 1.2; w.mid *= 1.1; }
        if (look.man) { w.mid *= 1.15; w.screen *= 1.2; }
      }
      const keys = Object.keys(w), total = keys.reduce((a, k) => a + Math.max(0, w[k]), 0);
      let r = Math.random() * total;
      for (const k of keys) { r -= Math.max(0, w[k]); if (r <= 0) return k; }
      return "inside";
    },

    // Resolve one CPU play. Returns yards, clock, and text.
    oppPlay(call, look, s, read) {
      const o = this.oppTeam.off, D = look.D, hurry = s.hurry, kill = s.kill;
      const NAME = { sneak: "QB sneak", inside: "inside run", outside: "outside run", draw: "draw", qbrun: "QB run", quick: "quick pass", mid: "intermediate pass", pa: "play-action pass", screen: "screen pass", deep: "deep pass" };
      const res = { yds: 0, sec: 6, text: "", call };
      const bump = read ? " (QB audible)" : "";
      if (["sneak", "inside", "outside", "draw", "qbrun"].includes(call)) {
        let m = { sneak: 2.3, inside: 4.5, outside: 4.9, draw: 4.6, qbrun: 5.4 }[call] * o.run / D + (7 - look.box) * 0.7;
        if (look.blitz) m += call === "draw" ? 2.2 : call === "qbrun" ? 1.0 : -0.4;
        if (call === "outside" && look.shell === 2) m += 0.4;
        let y = m + gauss() * 2.9;
        if (chance(0.07)) y += rand(7, 24);
        if (chance(0.08)) y = -rand(1, 3);
        if (call === "sneak" && s.toGo <= 1) y = chance(0.68 * o.run / D) ? Math.max(1, s.toGo) : 0;
        res.yds = Math.round(clamp(y, -5, 80));
        res.sec = hurry ? rand(3.5, 5) : kill ? rand(6.5, 8.5) : rand(5.5, 7.5);
        res.text = `${NAME[call]}${bump}, ${res.yds >= 0 ? "+" : ""}${res.yds}`;
        return res;
      }
      // Passing: pressure, throw-aways, completions, interceptions.
      const P = { quick: { comp: 0.76, mean: 6, sd: 3.5, int: 0.012, pr: 0.45 }, screen: { comp: 0.8, mean: 5.5, sd: 6, int: 0.008, pr: 0.35 },
                  mid: { comp: 0.63, mean: 12, sd: 5, int: 0.027, pr: 1 }, deep: { comp: 0.4, mean: 24, sd: 8, int: 0.055, pr: 1.25 },
                  pa: { comp: 0.64, mean: 14, sd: 6.5, int: 0.024, pr: 0.8 } }[call];
      let pressure = clamp((look.blitz ? 0.42 : 0.24) / o.line * P.pr * (D > 1 ? 1.05 : 0.95), 0.04, 0.75);
      if (read && look.blitz && (call === "quick" || call === "screen")) pressure *= 0.7;   // hot read beats the blitz
      let comp = P.comp * (0.88 + 0.12 * o.qb), intr = P.int * clamp(1.5 - 0.5 * o.qb, 0.7, 1.3), mean = P.mean;
      // Each defensive call has a strength and a weakness.
      const zone = !look.man;
      if (zone && look.shell === 1) {                                    // Cover 3: great vs deep, soft in the flats
        if (call === "deep") { comp -= 0.07; mean -= 2.5; } else if (call === "quick") { comp += 0.06; mean += 0.9; }
      } else if (zone) {                                                 // Cover 2: holes in the middle, safe on the sides
        if (call === "deep") { comp -= 0.06; mean -= 2.5; } else if (call === "mid") { comp += 0.03; mean += 0.6; } else if (call === "quick") comp -= 0.05;
      } else if (!look.blitz) {                                          // Man press: wins quick throws, beaten by crossers and shots
        if (call === "quick") comp -= 0.04; else if (call === "mid") { comp += 0.04; mean += 0.6; } else if (call === "deep") comp += 0.05;
      }
      if (call === "pa") { if (look.box >= 7) { comp += 0.05; mean += 2.5; } else mean -= 1; }   // linebackers bite on the fake
      if (look.blitz) { if (call === "quick") { comp += 0.02; mean += 0.6; } if (call === "screen") mean += 4; if (call === "deep") comp += 0.02; }
      const pressured = chance(pressure);
      res.sec = hurry ? rand(3, 4.5) : kill ? rand(5.5, 7) : rand(5, 6.5);
      if (pressured) {
        const sackP = 0.26 * clamp(1.4 - 0.4 * o.qb, 0.7, 1.2) * (call === "quick" || call === "screen" ? 0.5 : 1);
        if (chance(sackP)) { res.yds = -Math.round(rand(3, 9)); res.sack = true; res.text = `sacked${bump}, ${res.yds}`; return res; }
        if (chance(clamp(0.18 + (o.qb - 0.9) * 0.9, 0.1, 0.5))) { res.sec = 2; res.text = `${NAME[call]} thrown away under pressure`; return res; }  // QB recognizes the pressure
        comp *= 0.62; intr += 0.025;
      }
      comp = clamp(comp / (0.5 + D * 0.5), 0.12, 0.9);
      if (chance(intr / D)) { res.turnover = true; res.spotDepth = { quick: 6, screen: 0, mid: 13, pa: 15, deep: 28 }[call]; res.text = `${NAME[call]} INTERCEPTED${bump}`; return res; }
      if (!chance(comp)) { res.sec = hurry ? 2 : rand(2, 3); res.text = `${NAME[call]} incomplete${pressured ? " (pressured)" : ""}`; return res; }
      let y = mean / (0.5 + D * 0.5) + gauss() * P.sd;
      if (call === "screen" && chance(0.1)) y += rand(10, 25);
      res.yds = Math.round(clamp(y, call === "screen" ? -2 : 1, 90));
      if (hurry && chance(0.4)) res.sec = 2.5;
      res.text = `${NAME[call]}${bump} complete, +${res.yds}`;
      return res;
    },

    oppRecord(call, r) {
      const mem = this.opp.mem;
      for (const k in mem) { mem[k].n *= 0.92; mem[k].y *= 0.92; }
      const m = mem[call] || (mem[call] = { n: 0, y: 0 });
      m.n += 1; m.y += r.turnover ? -6 : r.yds;
      this.opp.sacks = (this.opp.sacks || 0) * 0.9 + (r.sack ? 1 : 0);
    },

    // Mid-game change of approach when the original plan stops working.
    oppAdjust(sacks) {
      const o = this.opp, mem = o.mem;
      if (o.stall < 2) return o.plan ? null : null;
      o.stall = 0;
      const ypp = k => (mem[k] && mem[k].n >= 2) ? mem[k].y / mem[k].n : null;
      const runY = [ypp("inside"), ypp("outside"), ypp("qbrun")].filter(v => v !== null), passY = [ypp("quick"), ypp("mid"), ypp("deep"), ypp("pa")].filter(v => v !== null);
      const avg = a => a.length ? a.reduce((p, q) => p + q, 0) / a.length : 5;
      let plan;
      if ((o.sacks || 0) > 1.2) plan = { name: "QUICK GAME", mods: { quick: 1.7, screen: 2, deep: 0.5, mid: 0.9 } };
      else if (avg(runY) < 3.2 && avg(passY) >= 4.5) plan = { name: "THROW MORE", mods: { inside: 0.6, outside: 0.6, mid: 1.4, quick: 1.3, deep: 1.2 } };
      else if (avg(passY) < 4 && avg(runY) >= 3.6) plan = { name: "RUN THE BALL", mods: { inside: 1.5, outside: 1.4, draw: 1.4, quick: 0.8, deep: 0.5 } };
      else plan = pick([{ name: "ATTACK DEEP", mods: { deep: 1.9, mid: 1.2 } }, { name: "SCREENS & DRAWS", mods: { screen: 2.4, draw: 1.8, deep: 0.6 } }]);
      if (o.plan && o.plan.name === plan.name) return null;
      o.plan = plan;
      return `CPU ADJUSTS: ${plan.name}`;
    },

    // ================= HUD text =================
    getScoutText() {
      const T = this.oppTeam; if (!T) return "";
      const a = this.defCall.adj, base = `AWAY: ${T.offName} offense • ${T.defName} defense`;
      return a.label ? `${base}\nDefense is ${a.label}.` : base;
    }
  };

  window.FootballAI = AI;
  Object.assign(window.FootballGame.prototype, methods);
})();
