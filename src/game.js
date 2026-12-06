// Game state and gameplay rules. Rendering is kept in render.js.
// All positions are in YARDS: x = 0 is your goal line, x = 100 is theirs,
// y runs from one sideline (0) to the other (53.3).
(() => {
  const FIELD_W = 53.3, MID = FIELD_W / 2;
  const QUARTER_SECONDS = 120;
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const rand = (min, max) => min + Math.random() * (max - min);

  // Gameplay tuning. Change these first when adjusting difficulty.
  const TUNING = {
    ballSpeed: 30,          // yards per second through the air
    maxThrow: 55,           // yards
    handoffDelay: 0.4,      // seconds after the snap before the QB hands off on run plays
    snapGuard: 0.25,        // seconds before a new formation accepts a snap
    autoAdvance: 2.4,       // seconds the play result stays on screen
    runoff: 14,             // clock burned between plays after an in-bounds tackle
    tackleRadius: 1.0,
    tackleTime: 0.45,       // seconds from a hit landing until the carrier is actually down
    tackleDrag: 0.3,        // speed multiplier on a carrier/QB while being wrapped up
    gangTackleTime: 0.12,   // seconds shaved off the tackle by each extra defender piling on
    carrierSpeed: 0.88,     // ball carriers run a bit slower than open runners
    pursuitSpeed: 1.04,     // defenders get a burst when chasing
    jukeMiss: 0.72,         // chance a defender whiffs on a juking carrier
    scrambleBoost: 1.28,    // QB speed multiplier while holding Shift (scramble)
    keeperBoost: 1.3,       // QB speed multiplier on a designed run (zone read, QB power, sneak...)
    scrambleError: 0.10,    // throw scatter per yard of distance while scrambling
    scrambleBaseError: 0.8, // base throw scatter (yards) while scrambling
    moveError: 0.04,        // throw scatter per yard at a steady walk/jog
    moveBaseError: 0.25,    // base throw scatter (yards) at a steady walk/jog
    setFeetTime: 0.4,       // seconds for the QB to plant and settle after moving
    // Catching. "Depth" is how far past the line of scrimmage the ball comes down.
    catchClean: 0.98,       // wide open, ball right on him
    catchStretch: 0.92,     // wide open, but he has to reach for it
    catchContested: 0.52,   // evenly contested with a defender
    deepFrom: 5,            // throws start getting harder past this depth...
    deepFull: 28,           // ...and are as hard as they get here
    deepOpenPenalty: 0.10,  // share of open catches lost on the deepest balls
    deepContestPenalty: 0.12,// contested catch odds lost on the deepest balls
    deepContestReach: 1.0,  // extra yards a defender can play a ball that hangs in the air
    // Running. Each handoff rolls how the blocking turns out.
    runStuffChance: 0.16,   // a front defender gets through clean
    runCreaseChance: 0.2,   // the hole opens up and the back seven is slow to fill it
    creaseDelay: [0.6, 1.3],// extra seconds the back seven is fooled when it does
    openFieldMiss: 0.14,    // extra chance a defensive back whiffs on a runner
    runRead: [0.2, 0.65],   // seconds the back seven needs to read a handoff
    runHold: [0.6, 3.0],    // seconds a lineman holds a run block
    climbHold: 0.45,        // linemen who climb to a linebacker don't hold him as long
    openFieldBoost: 0.1,   // extra carrier speed once he has daylight
    openFieldRange: 6       // yards of clear space ahead that counts as daylight
  };

  // speed = top speed (yd/s), accel = how quickly a player can change direction.
  const ATTRS = {
    QB: { speed: 5.5, accel: 30 }, RB: { speed: 7.5, accel: 32 }, WR: { speed: 7.7, accel: 30 },
    TE: { speed: 6.7, accel: 24 }, OL: { speed: 4.8, accel: 20 }, DL: { speed: 5.3, accel: 20 },
    LB: { speed: 6.4, accel: 22 }, CB: { speed: 7.3, accel: 23 }, S:  { speed: 7.2, accel: 22 }
  };

  // Route points are [yards downfield, yards toward the nearest sideline]
  // measured from where the player lines up. A negative second value breaks inside.
  const ROUTES = {
    go:       { pts: [[40, 0]] },
    fade:     { pts: [[40, 6]] },
    seam:     { pts: [[6, -1], [40, -1]] },
    slant:    { pts: [[3, 0], [12, -9]] },
    out:      { pts: [[8, 0], [8.5, 8]] },
    deepout:  { pts: [[14, 0], [14.5, 10]] },
    in:       { pts: [[10, 0], [10.5, -14]] },
    curl:     { pts: [[10, 0], [8, -1.5]], sit: true },
    hitch:    { pts: [[6, 0], [4.5, -1]], sit: true },
    comeback: { pts: [[14, 0], [11, 2.5]], sit: true },
    post:     { pts: [[11, 0], [26, -11]] },
    corner:   { pts: [[10, 0], [22, 9]] },
    drag:     { pts: [[2, 0], [5, -22]] },
    cross:    { pts: [[6, 0], [12, -30]] },
    flat:     { pts: [[1, 4], [4, 13]] },
    swing:    { pts: [[-1, 6], [3, 12]] },
    wheel:    { pts: [[0.5, 5], [8, 12], [40, 13]] },
    check:    { pts: [[4, 2]], sit: true },
    // Under-center and NFL staples
    stick:    { pts: [[5.5, 0]], sit: true },
    dig:      { pts: [[14, 0], [14.5, -14]] },
    shallow:  { pts: [[1.5, 0], [3, -27]] },
    over:     { pts: [[4, 0], [17, -26]] },
    leak:     { pts: [[-1.5, -6], [6, -18]] },
    orbit:    { pts: [[-2.5, -17], [-1.5, -23]] },
    // Screens: the receiver settles behind the line and waits
    slip:     { pts: [[-1.5, 3]], sit: true },
    rbscreen: { pts: [[-2.5, 9]], sit: true },
    tescreen: { pts: [[-1.2, 4]], sit: true },
    tunnel:   { pts: [[-1.2, -2]], sit: true },
    bubble:   { pts: [[-1.5, 4], [-1, 9]], sit: true }
  };

  // Every play belongs to one formation (`form`) and is listed under one or more of the four
  // offense systems below (OFFENSES). Optional flags:
  //   gap     yards toward the y = 0 sideline that the runner aims (negative aims the other way)
  //   delay   seconds before the QB gives or keeps the ball
  //   draw / misdirect   the back seven is fooled for an extra moment
  //   keep    designed QB run;  read: QB reads the backside end and gives or keeps
  //   jet     the slot receiver (H) takes the handoff;  rpo: run play, but you may throw before the handoff
  //   pa      play action (linebackers bite);  boot: QB rolls out toward the tight end
  //   screen  linemen release downfield when the ball is thrown
  //   duo / lead / counter  blocking flavors that change the odds of the hole opening
  const P = (name, form, type, X, Z, H, Y, RB, extra = {}) => ({ name, form, type, X, Z, H, Y, RB, ...extra });
  const B = "block";
  const PLAYS = [
    // ---- Shanahan / McVay: same-looking runs and passes, mostly under center ----
    P("INSIDE ZONE",   "UC SINGLEBACK", "run", B, B, B, B, "mesh", { gap: 2, creaseMod: 0.05, desc: "Zone blocking, one cut. The staple of the system." }),
    P("OUTSIDE ZONE",  "UC SINGLEBACK", "run", B, B, B, B, "mesh", { gap: 8, stuffMod: 0.03, creaseMod: 0.06, desc: "Wide zone stretch. Linebackers flow, back cuts up." }),
    P("ORBIT ZONE",    "UC SINGLEBACK", "run", B, B, "orbit", B, "mesh", { gap: 7, delay: 0.5, creaseMod: 0.05, desc: "Orbit motion across the formation, then outside zone." }),
    P("JET SWEEP",     "UC SINGLEBACK", "run", B, B, "jetmesh", B, B, { gap: -11, delay: 0.5, jet: true, desc: "Slot receiver in motion takes the handoff to the edge." }),
    P("TOSS",          "UC I-FORM",     "run", B, B, B, B, "mesh", { gap: 12, delay: 0.3, desc: "Quick pitch to the edge behind the fullback." }),
    P("LEAD DIVE",     "UC I-FORM",     "run", B, B, B, B, "mesh", { gap: 1, lead: true, desc: "Fullback leads through the hole. Short-yardage downhill." }),
    P("OUTSIDE ZONE BOOT", "UC SINGLEBACK", "pass", "post", "corner", "drag", "flat", "check", { pa: true, boot: true, desc: "Fake the stretch, roll to the tight end side, crossers behind." }),
    P("YANKEE",        "UC TWO-TE",     "pass", "post", "cross", "check", "flat", "check", { pa: true, desc: "Play-action deep post plus a deep cross." }),
    P("SHALLOW CROSS", "UC SINGLEBACK", "pass", "dig", "corner", "shallow", "shallow", "flat", { desc: "Two shallow crossers, dig over the top. McVay staple." }),
    P("DEEP OVER",     "UC TWO-TE",     "pass", "go", "over", "leak", "seam", "check", { pa: true, desc: "Play-action, deep over route with a seam to hold the safety." }),
    P("SLIP SCREEN",   "UC SINGLEBACK", "pass", B, B, B, B, "slip", { screen: true, desc: "Back slips out behind the line, linemen release." }),
    P("PLAY-ACTION POST", "UC I-FORM",  "pass", "post", "go", "flat", "out", "check", { pa: true, desc: "Sell the I-form run, then a post and a go over the top." }),

    // ---- Reid / spread West Coast: shotgun, RPOs, space ----
    P("GUN INSIDE ZONE", "GUN DOUBLES", "run", B, B, B, B, "mesh", { gap: 2, creaseMod: 0.03, desc: "Inside zone from the gun with spread spacing." }),
    P("HB DRAW",       "GUN DOUBLES",   "run", B, B, B, B, "mesh", { gap: 2, delay: 0.85, draw: true, desc: "Fake pass, delayed handoff up the middle." }),
    P("RPO SLANT",     "GUN DOUBLES",   "run", "slant", B, "hitch", B, "mesh", { gap: 3, delay: 0.95, rpo: true, desc: "Zone run with a slant tagged. Click to throw before the handoff." }),
    P("RPO BUBBLE",    "GUN TRIPS",     "run", B, B, "bubble", B, "mesh", { gap: 4, delay: 0.95, rpo: true, desc: "Zone run with a bubble screen tagged to the slot." }),
    P("MESH",          "GUN DOUBLES",   "pass", "post", "in", "drag", "drag", "flat", { desc: "Two rubbing drags underneath, post over the top." }),
    P("SMASH",         "GUN DOUBLES",   "pass", "curl", "curl", "corner", "out", "check", { desc: "Hitch under a corner. High-low the cornerback." }),
    P("FOUR VERTS",    "EMPTY",         "pass", "go", "go", "seam", "seam", "out", { desc: "Five-wide, four verticals. Read the safeties." }),
    P("STICK",         "GUN TRIPS",     "pass", "slant", "go", "flat", "stick", "check", { desc: "Quick stick by the tight end, slot to the flat." }),
    P("TUNNEL SCREEN", "GUN DOUBLES",   "pass", "tunnel", B, B, B, "check", { screen: true, desc: "Receiver steps back, blockers bunch in front of him." }),
    P("RB SCREEN",     "PISTOL",        "pass", B, B, B, B, "rbscreen", { screen: true, desc: "Let the rush by, dump it to the back behind the line." }),
    P("FLOOD",         "GUN TRIPS",     "pass", "curl", "go", "corner", "out", "swing", { desc: "Three levels on one side: go, corner, out." }),
    P("SHALLOW DIGS",  "GUN DOUBLES",   "pass", "dig", "go", "shallow", "seam", "flat", { desc: "Shallow cross underneath a deep dig." }),

    // ---- Concept-driven / multiple: Erhardt-Perkins and Payton trees ----
    P("DUO",           "UC TWO-TE",     "run", B, B, B, B, "mesh", { gap: 3, duo: true, stuffMod: -0.04, creaseMod: 0.06, desc: "Double teams at the point of attack, back reads the hole." }),
    P("COUNTER",       "UC I-FORM",     "run", B, B, B, B, "mesh", { gap: 5, delay: 0.7, counter: true, misdirect: true, lead: true, desc: "Guard and fullback pull the opposite way from the first step." }),
    P("POWER",         "UC I-FORM",     "run", B, B, B, B, "mesh", { gap: 5, lead: true, desc: "Backside guard pulls, fullback kicks out." }),
    P("SNAG",          "GUN BUNCH",     "pass", "slant", "corner", "stick", "flat", "check", { desc: "Corner, stick, flat. Triangle read from the bunch." }),
    P("SAIL",          "GUN TRIPS",     "pass", "post", "go", "deepout", "flat", "check", { desc: "Go route clears for the deep out, flat underneath." }),
    P("DAGGER",        "GUN DOUBLES",   "pass", "go", "out", "seam", "dig", "check", { desc: "Seam clears the safety, the dig is the target." }),
    P("TE SCREEN",     "UC TWO-TE",     "pass", B, B, B, "tescreen", "check", { screen: true, desc: "Tight end slips out and the line gets in front of him." }),

    // ---- QB-centric option and power spread ----
    P("ZONE READ",     "PISTOL",        "run", B, B, B, B, "mesh", { gap: 3, delay: 0.55, read: true, desc: "QB reads the backside end: he crashes, you keep it." }),
    P("QB POWER",      "GUN SPLIT BACKS", "run", B, B, B, B, "mesh", { gap: 5, delay: 0.5, keep: true, stuffMod: -0.06, creaseMod: 0.05, desc: "Quarterback runs behind the pulling guard." }),
    P("QB SWEEP",      "GUN DOUBLES",   "run", B, B, B, B, "mesh", { gap: 10, delay: 0.45, keep: true, desc: "Bash look: back goes away, QB bounces outside." }),
    P("QB DRAW",       "GUN DOUBLES",   "run", B, B, B, B, "mesh", { gap: 1, delay: 0.8, keep: true, draw: true, desc: "Fake drop, quarterback runs up the middle." }),
    P("QB SNEAK",      "UC SINGLEBACK", "run", B, B, B, B, "mesh", { gap: 0, delay: 0.15, keep: true, sneak: true, creaseMod: -0.2, desc: "Under center, push the pile. Short yardage." }),
    P("VERTICALS",     "GUN DOUBLES",   "pass", "go", "go", "seam", "seam", "check", { desc: "Air Coryell: four verticals, stretch the safeties." }),
    P("CORNER POST",   "GUN DOUBLES",   "pass", "corner", "post", "out", "in", "flat", { desc: "Corner and post break away from each other." }),
    P("DEEP CROSS",    "GUN DOUBLES",   "pass", "cross", "go", "drag", "seam", "check", { desc: "Deep cross with a drag underneath. Needs time." })
  ];
  const playNamed = name => PLAYS.find(p => p.name === name);

  // Formations. Positions are [yards behind the line of scrimmage, y across the field];
  // the left/right look is mirrored by the FLIP button. `qb` = how far behind the line the QB stands;
  // `uc` = under center. `hPos` changes who plays the H spot (a back or a second tight end).
  const W6 = FIELD_W - 6;
  const FORMATIONS = {
    "GUN DOUBLES":     { qb: 5,   note: "3 wide, TE, back beside QB",
      pos: { X: [0.7, 6], Z: [0.7, W6], H: [1.5, 14.5], Y: [0.8, MID + 7.8], RB: [5.2, MID - 2.8] } },
    "GUN TRIPS":       { qb: 5,   note: "3 receivers to one side",
      pos: { X: [0.7, 6], Z: [0.7, W6], H: [1.5, FIELD_W - 12.5], Y: [0.8, MID + 7.8], RB: [5.2, MID - 2.8] } },
    "GUN SPLIT BACKS": { qb: 5,   note: "two backs beside the QB, TE tight", hPos: "RB", hNum: 34,
      pos: { X: [0.7, 6], Z: [0.7, W6], H: [5.2, MID + 3], Y: [0.8, MID + 7.8], RB: [5.2, MID - 3] } },
    "GUN BUNCH":       { qb: 5,   note: "three tight to one side",
      pos: { X: [0.7, 6], Z: [0.7, FIELD_W - 8], H: [1.6, FIELD_W - 10.5], Y: [1.0, FIELD_W - 13], RB: [5.2, MID - 2.8] } },
    "EMPTY":           { qb: 5,   note: "5 wide, no back",
      pos: { X: [0.7, 4], Z: [0.7, FIELD_W - 4], H: [1.4, 11], Y: [1.4, FIELD_W - 12], RB: [1.4, 18.5] } },
    "PISTOL":          { qb: 3.6, note: "QB close, back directly behind",
      pos: { X: [0.7, 6], Z: [0.7, W6], H: [1.5, 14.5], Y: [0.8, MID + 7.8], RB: [6.6, MID] } },
    "UC SINGLEBACK":   { qb: 1.8, uc: true, note: "under center, 11 personnel",
      pos: { X: [0.7, 6], Z: [0.7, W6], H: [1.5, 14.5], Y: [0.8, MID + 7.8], RB: [6, MID] } },
    "UC I-FORM":       { qb: 1.8, uc: true, note: "under center, fullback + back (22 personnel)", hPos: "RB", hNum: 40,
      pos: { X: [0.7, 6], Z: [0.7, W6], H: [3.6, MID], Y: [0.8, MID + 7.8], RB: [6.8, MID] } },
    "UC TWO-TE":       { qb: 1.8, uc: true, note: "under center, two tight ends (12 personnel)", hPos: "TE", hNum: 86,
      pos: { X: [0.7, 6], Z: [0.7, W6], H: [0.8, MID - 7.8], Y: [0.8, MID + 7.8], RB: [6, MID] } }
  };
  for (const name in FORMATIONS) FORMATIONS[name].name = name;

  // The four offense systems: each one is a tab on the playcall screen.
  const OFFENSES = [
    { name: "SHANAHAN / McVAY", short: "SHANAHAN/McVAY",
      note: "Illusion of complexity: zone runs and boots that look alike",
      plays: ["INSIDE ZONE", "OUTSIDE ZONE", "ORBIT ZONE", "JET SWEEP", "TOSS", "LEAD DIVE", "OUTSIDE ZONE BOOT", "YANKEE", "SHALLOW CROSS", "DEEP OVER", "SLIP SCREEN", "PLAY-ACTION POST"] },
    { name: "REID / SPREAD WEST COAST", short: "REID SPREAD",
      note: "Space and answers: shotgun, RPOs, screens, layered throws",
      plays: ["GUN INSIDE ZONE", "HB DRAW", "RPO SLANT", "RPO BUBBLE", "MESH", "SMASH", "FOUR VERTS", "STICK", "TUNNEL SCREEN", "RB SCREEN", "FLOOD", "SHALLOW DIGS"] },
    { name: "CONCEPT-DRIVEN / MULTIPLE", short: "MULTIPLE",
      note: "Same concepts from different personnel, duo and counter",
      plays: ["DUO", "COUNTER", "POWER", "PLAY-ACTION POST", "DEEP OVER", "SNAG", "SAIL", "DAGGER", "MESH", "TE SCREEN", "SLIP SCREEN", "FOUR VERTS"] },
    { name: "QB-CENTRIC OPTION & POWER", short: "OPTION & POWER",
      note: "Eleven attackers: the QB runs, power runs set up vertical shots",
      plays: ["ZONE READ", "QB POWER", "QB SWEEP", "QB DRAW", "QB SNEAK", "RPO SLANT", "POWER", "OUTSIDE ZONE BOOT", "VERTICALS", "CORNER POST", "DEEP CROSS", "TUNNEL SCREEN"] }
  ];

  // Where one route goes, in field yards, for a player who starts at (x, y).
  function buildRoute(name, x, y, los, form) {
    if (name === "block") return null;
    const uc = !!(form && form.uc), qb = form ? form.qb : 5;
    if (name === "mesh") return [[los - (uc ? 2.9 : 4.6), MID - (uc ? 0.9 : 1.3)]];
    if (name === "jetmesh") return [[los - Math.max(2.6, qb - 0.9), MID + 0.8]];
    const side = y < MID ? -1 : 1;                 // "outward" direction for this player
    return ROUTES[name].pts.map(([dx, out]) => [Math.min(108, los + dx), clamp(y + out * side, 2, FIELD_W - 2)]);
  }

  // Role -> {x, y} for a formation at the given line of scrimmage.
  function layout(form, los, flip) {
    const out = {};
    for (const role in form.pos) {
      const [back, y] = form.pos[role];
      out[role] = { x: los - back, y: flip ? FIELD_W - y : y };
    }
    return out;
  }

  function makePlayer(team, pos, num, x, y, extra = {}) {
    return {
      team, pos, num, x, y, vx: 0, vy: 0, ...ATTRS[pos],
      stun: 0, react: 0, engaged: null, engageTime: 0, immune: 0, step: 0, ...extra
    };
  }

  // Accelerate a player toward a desired velocity, then move them.
  function drive(p, dvx, dvy, dt) {
    const ax = dvx - p.vx, ay = dvy - p.vy, d = Math.hypot(ax, ay);
    const maxStep = p.accel * dt;
    if (d > maxStep) { p.vx += ax / d * maxStep; p.vy += ay / d * maxStep; }
    else { p.vx = dvx; p.vy = dvy; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.step += Math.hypot(p.vx, p.vy) * dt;
  }

  // Head toward a point. With `arrive`, slow down and stop on it.
  function seek(p, tx, ty, dt, speed = p.speed, arrive = true) {
    const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
    if (d < 0.05) return drive(p, 0, 0, dt);
    const s = arrive ? Math.min(speed, d * 4) : speed;
    drive(p, dx / d * s, dy / d * s, dt);
  }

  // Seconds until a chaser moving at `speed` could meet a runner (capped).
  function interceptTime(chaser, runner, speed) {
    for (let t = 0.1; t < 2.5; t += 0.1)
      if (Math.hypot(runner.x + runner.vx * t - chaser.x, runner.y + runner.vy * t - chaser.y) <= speed * t) return t;
    return clamp(dist(chaser, runner) / speed, 0, 1);
  }

  function runRoute(p, dt) {
    const r = p.route;
    if (!r) return drive(p, 0, 0, dt);
    if (r.index < r.pts.length) {
      const [tx, ty] = r.pts[r.index];
      const last = r.index === r.pts.length - 1;
      seek(p, tx, ty, dt, p.speed, last && r.sit);
      if (Math.hypot(tx - p.x, ty - p.y) < (last ? 0.5 : 0.9)) {
        const from = r.index === 0 ? r.start : r.pts[r.index - 1];
        const len = Math.hypot(tx - from[0], ty - from[1]) || 1;
        r.heading = [(tx - from[0]) / len, (ty - from[1]) / len];
        r.index++;
      }
      return;
    }
    if (r.sit) return drive(p, 0, 0, dt);
    // Keep running the final direction, bending upfield at the sideline.
    let [hx, hy] = r.heading;
    if ((p.y < 2.5 && hy < 0) || (p.y > FIELD_W - 2.5 && hy > 0)) { hy = 0; hx = 1; r.heading = [hx, hy]; }
    if (p.x > 107) return drive(p, 0, 0, dt);
    drive(p, hx * p.speed, hy * p.speed, dt);
  }

  const QUICK = "1234567890-=";   // quick-pick keys for plays 1-12

  class FootballGame {
    constructor() {
      this.keys = new Set();
      this.newGame();
    }

    newGame() {
      this.score = 0;
      this.awayScore = 0;
      this.quarter = 1;
      this.clock = QUARTER_SECONDS;
      this.clockFraction = 0;
      this.down = 1;
      this.ballOn = 25;
      this.firstDownAt = 35;
      this.conversion = false;
      this.offIndex = 0;
      this.flip = false;
      this.playIndex = PLAYS.indexOf(playNamed(OFFENSES[0].plays[0]));
      this.ratings = {};
      this.stats = { passYards: 0, rushYards: 0, completions: 0, attempts: 0 };
      this.initAI();
      this.lineUp(false);
    }

    // ---------- Formation ----------
    lineUp(applyRunoff = true) {
      if (applyRunoff && this.runningClock && !this.conversion) {
        this.tickClock(TUNING.runoff);
        if (this.checkPeriodEnd()) return;
      }
      this.runningClock = false;
      this.flip = false;
      this.menu = { open: true, f: this.offIndex, i: Math.max(0, OFFENSES[this.offIndex].plays.indexOf(this.play.name)) };
      this.callDefense();     // adaptive: situation + scouting report (ai.js)
      this.buildFormation();
      this.state = "ready";
      this.stateTime = 0;
      this.message = this.down === 4 && !this.conversion
        ? "4th down. Go for it, punt, or kick."
        : "Pick a play.";
    }

    buildFormation() {
      const los = this.ballOn, C = MID, play = PLAYS[this.playIndex];
      const cap = x => Math.min(x, 109);
      const form = this.formation, at = layout(form, los, this.flip);
      const ol = [-5.2, -2.6, 0, 2.6, 5.2].map((dy, i) =>
        makePlayer("off", "OL", [74, 66, 55, 67, 72][i], los - 0.7, C + dy));
      this.qb = makePlayer("off", "QB", 12, los - form.qb, C);
      const rb = makePlayer("off", "RB", 22, at.RB.x, at.RB.y, { role: "RB" });
      const te = makePlayer("off", "TE", 87, at.Y.x, at.Y.y, { role: "Y" });
      const x = makePlayer("off", "WR", 11, at.X.x, at.X.y, { role: "X" });
      const z = makePlayer("off", "WR", 81, at.Z.x, at.Z.y, { role: "Z" });
      // The H spot is a slot receiver, a second back (fullback) or a second tight end, depending on the formation.
      const h = makePlayer("off", form.hPos || "WR", form.hNum || 13, at.H.x, at.H.y, { role: "H" });
      this.receivers = [x, h, te, z, rb];
      this.rb = rb;
      this.offense = [...ol, this.qb, ...this.receivers];
      for (const rec of this.receivers) this.assignRoute(rec, play);

      // 4-2-5: four down linemen, two linebackers, five defensive backs.
      const dl = [-6.8, -1.7, 1.9, 6.8].map((dy, i) =>
        makePlayer("def", "DL", [91, 95, 97, 99][i], cap(los + 0.8), C + dy, { job: "rush" }));
      const will = makePlayer("def", "LB", 52, cap(los + 4.8), C - 3.2);
      const mike = makePlayer("def", "LB", 54, cap(los + 4.8), C + 3.6);
      const cb1 = makePlayer("def", "CB", 21, cap(los + 5.5), x.y);
      const cb2 = makePlayer("def", "CB", 24, cap(los + 5.5), z.y);
      const nickel = makePlayer("def", "CB", 29, cap(los + 4.5), h.y + 0.5);
      const ss = makePlayer("def", "S", 33, cap(los + 7.5), te.y > C ? C + 11 : C - 11);
      const fs = makePlayer("def", "S", 31, cap(los + 13), C - 1);
      this.defense = [...dl, will, mike, cb1, cb2, nickel, ss, fs];

      const man = (d, target) => { d.job = "man"; d.mark = target; d.cushion = rand(2.5, 5); };
      const zone = (d, dx, y, deep = false) => { d.job = "zone"; d.zone = { x: cap(los + dx), y, deep }; };
      if (this.coverage === "man") {
        man(cb1, x); man(cb2, z); man(nickel, h); man(ss, te); man(will, rb);
        zone(mike, 6, C + 1);
        zone(fs, 15, C, true);
      } else {
        // Corners take the deep thirds on their own side; the nickel and strong safety
        // take the flats on the side of the slot receiver and the tight end.
        zone(cb1, 16, cb1.y < cb2.y ? 8 : FIELD_W - 8, true); zone(cb2, 16, cb1.y < cb2.y ? FIELD_W - 8 : 8, true); zone(fs, 17, C, true);
        const nickelLeft = h.y < te.y;
        zone(nickel, 6, nickelLeft ? 12 : FIELD_W - 12); zone(ss, 6, nickelLeft ? FIELD_W - 13 : 13);
        zone(will, 7, C - 5); zone(mike, 7, C + 5);
      }
      this.applyDefenseCall();

      this.players = [...this.offense, ...this.defense];
      this.ball = { x: los, y: C, z: 0, state: "snap" };
      this.carrier = null;
      this.pass = null;
      this.aim = null;
      this.kick = null;
      this.dropback = null;
    }

    assignRoute(rec, play) {
      const name = play[rec.role];
      rec.assignment = name;
      rec.route = null;
      const pts = buildRoute(name, rec.x, rec.y, this.ballOn, this.formation);
      if (!pts) return;
      rec.route = { pts, index: 0, start: [rec.x, rec.y], heading: [1, 0], sit: name === "mesh" || name === "jetmesh" || !!ROUTES[name]?.sit };
    }

    get play() { return PLAYS[this.playIndex]; }
    get formation() { return FORMATIONS[this.play.form]; }

    // Where the back aims on a run, in field y. FLIP mirrors it.
    get runLane() { return clamp(MID - (this.flip ? -1 : 1) * (this.play.gap || 0), 3, FIELD_W - 3); }

    // ---------- Input ----------
    keyDown(key, repeat = false) {
      key = key.toLowerCase();
      this.keys.add(key);
      if (repeat) return;
      if (this.state === "ready") {
        if (key === "p") this.punt();
        else if (key === "k") this.startKick("fg");
        else if (this.menu.open) this.menuKey(key);
        else if (key === "e") this.snap();
        else if (key === "q") this.openMenu();
        else if (key === "f") this.flipPlay();
      } else if (this.state === "live") {
        if (key === " ") this.dive();
      } else if (this.state === "over") {
        if (key === "e" && this.stateTime > TUNING.snapGuard) this.advance();
      } else if (this.state === "pat") {
        if (key === "k") this.startKick("pat");
        else if (key === "e") this.goForTwo();
      } else if (this.state === "kick") {
        if (key === "e" || key === "k" || key === " ") this.strikeKick();
      } else if (this.state === "drive") {
        if (key === "e" && this.stateTime > 0.5) this.finishOpponentDrive();
      } else if (this.state === "final") {
        if (key === "e" && this.stateTime > 0.8) this.newGame();
      }
    }
    keyUp(key) { this.keys.delete(key.toLowerCase()); }
    releaseKeys() { this.keys.clear(); }

    // ---------- Playcalling screen (formation -> play, like ESPN NFL 2K5) ----------
    openMenu() {
      if (this.state !== "ready") return;
      const list = OFFENSES[this.offIndex].plays;
      this.menu = { open: true, f: this.offIndex, i: Math.max(0, list.indexOf(this.play.name)) };
    }

    menuKey(key) {
      const m = this.menu, n = OFFENSES.length;
      const plays = () => OFFENSES[m.f].plays;
      if (key === "arrowleft" || key === "a") { m.f = (m.f + n - 1) % n; m.i = Math.min(m.i, plays().length - 1); this.previewMenu(); }
      else if (key === "arrowright" || key === "d") { m.f = (m.f + 1) % n; m.i = Math.min(m.i, plays().length - 1); this.previewMenu(); }
      else if (key === "arrowup" || key === "w") { m.i = (m.i + plays().length - 1) % plays().length; this.previewMenu(); }
      else if (key === "arrowdown" || key === "s") { m.i = (m.i + 1) % plays().length; this.previewMenu(); }
      else if (key === "f") this.flipPlay();
      else if (key === "e" || key === "enter") this.confirmPlay();
      else if (QUICK.includes(key) && QUICK.indexOf(key) < plays().length) { m.i = QUICK.indexOf(key); this.confirmPlay(); }
    }

    // The field behind the menu shows the highlighted formation and play.
    previewMenu() {
      const m = this.menu;
      this.offIndex = m.f;
      this.playIndex = PLAYS.indexOf(playNamed(OFFENSES[m.f].plays[m.i]));
      this.buildFormation();
    }

    confirmPlay() {
      this.previewMenu();
      this.menu.open = false;
      this.stateTime = Math.max(this.stateTime, TUNING.snapGuard);
      this.message = `${this.play.name} from ${this.formation.name}. Press E to snap.`;
    }

    // Mirror the formation and the play (F), as in 2K5's "flip play".
    flipPlay() {
      if (this.state !== "ready") return;
      this.flip = !this.flip;
      this.buildFormation();
    }

    // The ONLY way a scrimmage play begins.
    snap() {
      if (this.state !== "ready" || this.stateTime < TUNING.snapGuard) return;
      this.state = "live";
      this.stateTime = 0;
      this.playTime = 0;
      this.scoutSnap();
      this.ball.state = "qb";
      this.qbUnsettled = 0;
      this.wrap = null;
      this.handoffTimer = this.play.delay || TUNING.handoffDelay;
      for (const d of this.defense) d.react = rand(0.1, 0.25);
      this.crease = false;
      this.dropDelay = 0; this.dropSpeed = 0.8; this.readKeep = false; this.readDef = null;
      if (this.play.read) this.setupRead();
      if (this.play.type === "run") { this.assignRunBlocks(); this.rollRunBlocking(); }
      else this.setupProtection();
      this.setupTricks();
      this.message = this.play.rpo ? "RPO: click to throw, or wait for the handoff."
        : this.play.type === "run" ? "Handing off..." : "Point with the mouse and click to pass.";
    }

    // Run plays have set assignments so linemen climb to the linebackers.
    assignRunBlocks() {
      const [lt, lg, c, rg, rt] = this.offense;
      const [de1, dt1, dt2, de2, will, mike, cb1, cb2, nickel, ss] = this.defense;
      const [x, h, te, z] = this.receivers;
      for (const [blocker, defender] of [[lt, de1], [lg, dt1], [rg, dt2], [rt, de2], [c, will],
        [te, mike], [x, cb1], [z, cb2], [h, nickel]]) blocker.mark = defender;
      // On the sweep the guard pulls for the play-side linebacker.
      if (Math.abs(this.play.gap) > 4) { lg.mark = will; c.mark = dt1; }
      // A tight end with nobody close enough would otherwise ignore his assignment.
      if (dist(te, ss) < dist(te, mike)) te.mark = ss;
      // A fullback or second tight end in the H spot leads through the hole at the nearest linebacker.
      if (this.formation.hPos) h.mark = Math.abs(will.y - this.runLane) < Math.abs(mike.y - this.runLane) ? will : mike;
      // On a read play the backside end is left unblocked on purpose.
      if (this.readDef) for (const o of this.offense) if (o.mark === this.readDef) o.mark = null;
    }

    // Not every run is blocked the same: sometimes a defender knifes through,
    // sometimes the hole is wide open.
    rollRunBlocking() {
      const roll = Math.random(), lane = this.runLane;
      const stuff = TUNING.runStuffChance + (this.defCall.adj.box || 0) * 0.09 + (this.oppTeam.def.stuff || 0) + (this.play.stuffMod || 0) - (this.play.lead ? 0.03 : 0);
      if (roll < stuff) {
        const near = this.defense
          .filter(d => (d.pos === "DL" || d.pos === "LB") && d !== this.readDef)
          .sort((a, b) => Math.abs(a.y - lane) - Math.abs(b.y - lane));
        const free = near[Math.floor(Math.random() * 2)];
        free.shoot = true; free.immune = 2.5; free.react = 0;
        for (const o of this.offense) if (o.mark === free) o.mark = null;
      } else if (roll < stuff + TUNING.runCreaseChance * (1 - (this.defCall.adj.box || 0) * 0.5) + (this.play.creaseMod || 0)) this.crease = true;
    }

    canThrow() {
      return this.state === "live" && this.ball.state === "qb" && !this.carrier && this.qb.x <= this.ballOn + 0.3;
    }

    // Who takes the ball on a run: the back, or the slot receiver on a jet sweep.
    handTarget() { return this.play.jet ? this.receivers[1] : this.rb; }
    wantsKeep() { return !!(this.play.keep || this.readKeep); }

    canHandoff() {
      if (this.wrap || !this.canThrow()) return false;
      if (this.wantsKeep()) return true;
      const t = this.handTarget();
      return dist(this.qb, t) < 3.6 && t.x < this.ballOn;
    }

    handoff() {
      if (!this.canHandoff()) return;
      this.aim = null;
      const keep = this.wantsKeep(), runner = keep ? this.qb : this.handTarget();
      // On a read the quarterback pulls it the opposite way from the back's lane.
      const lane = this.readKeep ? clamp(2 * MID - this.runLane, 3, FIELD_W - 3) : this.runLane;
      if (this.readDef) this.readDef.reading = null;
      this.giveBallTo(runner, "handoff");
      // On run plays the runner first presses toward the called gap.
      if (this.play.type === "run") runner.burst = { y: lane, time: Math.abs(this.play.gap) > 4 ? 0.9 : 0.35 };
      this.message = this.play.read ? (keep ? "Read: he crashed. Keeper! W/S steer, SPACE dive." : "Read: he stayed home. Handoff!")
        : keep ? "Keeper! W/S steer, SPACE dive." : "Handoff! W/S steer, SPACE dive.";
    }

    // Zone read: the end on the side away from the back's lane is left unblocked.
    // If he crashes down toward the back, the quarterback keeps it.
    setupRead() {
      const ends = this.defense.filter(d => d.pos === "DL").sort((a, b) => a.y - b.y);
      const d = this.runLane < MID ? ends[ends.length - 1] : ends[0];
      d.reading = { crash: Math.random() < 0.45 };
      this.readDef = d; this.readKeep = d.reading.crash;
    }

    // Play-specific setup that runs right after the protection or run blocking is set.
    setupTricks() {
      const p = this.play, uc = this.formation.uc;
      if (uc && p.type === "pass") {                         // a five-step drop instead of a seven-step
        this.dropSpot = { x: Math.max(-8.5, this.ballOn - 6.2), y: MID };
        this.dropback = { ...this.dropSpot };
      }
      if (p.pa || p.rpo) {
        // Linebackers and safeties in zone step up at the run fake.
        const amt = p.pa ? 1 : 0.55;
        for (const d of this.defense) {
          if (d.job !== "zone" || d.zone.deep || (d.pos !== "LB" && d.pos !== "S")) continue;
          d.bite = rand(0.4, 0.85) * amt * clamp(1.4 - (d.sk ? d.sk.aware : 1) * 0.4, 0.6, 1.1);
        }
      }
      if (p.pa) this.dropDelay = 0.55;                       // the fake before the QB turns away
      if (p.boot) {
        const dir = this.flip ? -1 : 1;
        this.dropSpot = { x: Math.max(-8.5, this.ballOn - (uc ? 4.2 : 5)), y: clamp(MID + dir * 6.5, 6, FIELD_W - 6) };
        this.dropback = { ...this.dropSpot };
        this.dropSpeed = 1.0;
      }
      if (p.screen && this.pace) this.pace *= 0.75;           // the rush is slow to get home on a screen
    }

    // When the ball leaves on a screen, the linemen away from the throw release and block downfield.
    releaseLine() {
      const spot = this.pass.ty;
      const line = [...this.offense.slice(0, 5)].sort((a, b) => Math.abs(a.y - spot) - Math.abs(b.y - spot));
      for (const o of line.slice(0, 3)) {
        if (o.mark && o.mark.engaged === o) o.mark.engaged = null;
        o.released = true; o.mark = null; o.blocking = false;
      }
      for (const d of this.defense) if (d.engaged?.released) d.engaged = null;
    }

    giveBallTo(player, how) {
      if (this.pocketActive()) this.releasePocket();
      this.dropback = null;
      this.carrier = player;
      this.wrap = null;
      player.how = how;
      player.jukeTime = 0; player.jukeCooldown = 0; player.diveTime = 0; player.slow = 0; player.grace = 0;
      player.engaged = null; player.stun = 0; player.open = 0;
      this.ball.state = "carried";
      // Handoffs fool the back seven for a moment longer than catches do.
      for (const d of this.defense) {
        let delay = how === "handoff" ? rand(...TUNING.runRead) : rand(0.1, 0.32);
        if (how === "handoff" && this.crease) delay += rand(...TUNING.creaseDelay);
        if (how === "handoff" && (this.play.draw || this.play.misdirect) && d.pos !== "DL") delay += rand(0.3, 0.55);   // drew the back seven out of the box
        d.react = d.shoot ? 0 : Math.max(d.react, d.pos === "DL" ? 0.1 : delay);
      }
    }

    // The player the user is controlling right now.
    controlled() {
      if (this.state !== "live") return null;
      if (this.carrier) return this.carrier;
      return this.ball.state === "qb" ? this.qb : null;
    }

    // Holding Shift makes the QB scramble: faster legs, shakier throws.
    isScrambling() {
      if (this.state !== "live" || !this.keys.has("shift")) return false;
      return this.carrier ? this.carrier === this.qb : this.ball.state === "qb";
    }

    // How unsettled the QB is: 0 = feet set, 1 = moving at base speed, ~1.28 = full scramble.
    // It jumps up with his speed and takes TUNING.setFeetTime to fall back to 0 once he stops.
    updateQbBalance(dt) {
      const q = this.qb;
      if (this.state !== "live" || this.ball.state !== "qb" || this.carrier) { this.qbUnsettled = 0; return; }
      const now = Math.hypot(q.vx, q.vy) / q.speed;
      this.qbUnsettled = Math.max(now, (this.qbUnsettled || 0) - dt * TUNING.scrambleBoost / TUNING.setFeetTime);
    }

    // Max yards a throw of `length` can miss by right now (0 when his feet are set).
    throwScatter(length) {
      const L = this.qbUnsettled || 0;
      if (L < 0.05) return 0;
      const walk = TUNING.moveBaseError + length * TUNING.moveError;
      const run = TUNING.scrambleBaseError + length * TUNING.scrambleError;
      const t = clamp((L - 1) / (TUNING.scrambleBoost - 1), 0, 1);   // 0 at a jog, 1 at a full scramble
      return (walk + (run - walk) * t) * Math.min(L, 1);
    }

    juke() {
      const p = this.carrier || (this.qb.x > this.ballOn ? this.qb : null);
      if (!p || p.jukeCooldown > 0 || p.diveTime > 0 || this.wrap) return;
      let dir = 0;
      if (this.keys.has("w") || this.keys.has("arrowup")) dir = -1;
      if (this.keys.has("s") || this.keys.has("arrowdown")) dir = 1;
      if (!dir) {
        const near = this.nearest(this.defense, p);
        dir = near.y > p.y ? -1 : 1;
      }
      p.jukeTime = 0.28; p.jukeCooldown = 1.1; p.jukeDir = dir;
    }

    dive() {
      const p = this.controlled();
      if (!p || p.diveTime > 0 || this.wrap) return;
      this.aim = null;
      if (!this.carrier) this.giveBallTo(this.qb, "scramble");
      p.diveTime = 0.32;
    }

    // ---------- Passing ----------
    // The mouse position (in yards) shows where the ball will go.
    setAim(x, y) { this.aim = { x, y }; }
    clearAim() { this.aim = null; }

    flightTime(x, y) { return 0.25 + Math.hypot(x - this.qb.x, y - this.qb.y) / TUNING.ballSpeed; }

    // Where a throw aimed at (x, y) will land: exactly there, up to maximum range.
    previewThrow(x, y) {
      const dx = x - this.qb.x, dy = y - this.qb.y, len = Math.hypot(dx, dy);
      const s = len > TUNING.maxThrow ? TUNING.maxThrow / len : 1;
      return { x: this.qb.x + dx * s, y: this.qb.y + dy * s, length: len * s };
    }

    // Where a receiver will be `time` seconds from now if they keep their route.
    predict(rec, time) {
      if (!rec.route || rec.protecting) return { x: rec.x, y: rec.y };
      if (rec.drill) return { x: rec.x + rec.vx * Math.min(time, 0.8), y: rec.y + rec.vy * Math.min(time, 0.8) };
      const ghost = { ...rec, route: { ...rec.route, heading: [...rec.route.heading] } };
      for (let t = 0; t < time; t += 1 / 60) runRoute(ghost, Math.min(1 / 60, time - t));
      return { x: ghost.x, y: ghost.y };
    }

    throwBall(x, y) {
      if (this.wrap || !this.canThrow()) return;
      const qb = this.qb;
      const aim = this.previewThrow(x, y);
      const len = aim.length;
      if (len < 2) return;
      let tx = aim.x, ty = aim.y;
      // Throwing on the run: the ball lands somewhere in a circle around the target.
      const scatter = this.throwScatter(len);
      if (scatter > 0) {
        const ang = Math.random() * Math.PI * 2, r = scatter * Math.sqrt(Math.random());
        tx += Math.cos(ang) * r;
        ty = clamp(ty + Math.sin(ang) * r, 0.5, FIELD_W - 0.5);
      }
      const time = this.flightTime(tx, ty);
      this.pass = { sx: qb.x, sy: qb.y, tx, ty, time, t: 0, peak: clamp(0.3 + len * 0.13, 0.5, 7), tipped: new Set(), hawks: [] };

      // Up to two receivers who can reach the spot go get the ball.
      this.pass.hawks = this.receivers
        .map(r => { const at = this.predict(r, time); return { r, gap: Math.hypot(at.x - tx, at.y - ty) }; })
        .filter(o => Math.hypot(o.r.x - tx, o.r.y - ty) <= o.r.speed * time + 1.5 && o.gap < 9)
        .sort((a, b) => a.gap - b.gap).slice(0, 2).map(o => o.r);
      if (this.pass.hawks.includes(this.rb) && this.rb.protecting) {
        if (this.rb.mark?.engaged === this.rb) this.rb.mark.engaged = null;
        this.rb.protecting = false; this.rb.blocking = false;
      }
      this.ball.state = "air";
      this.aim = null;
      if (this.play.screen) this.releaseLine();
      this.stats.attempts++;
      for (const d of this.defense) d.ballReact = (rand(0.28, 0.55) + (d.job === "man" ? 0.1 : 0)) * this.reactScale(d);
      this.scoutThrow();
      this.message = "Pass in the air!";
    }

    // ---------- Simulation ----------
    update(dt) {
      this.stateTime += dt;
      if (this.state === "over" && this.stateTime >= TUNING.autoAdvance) return this.advance();
      if (this.state === "kick") return this.updateKick(dt);
      if (this.state !== "live") return;

      this.playTime += dt;
      if (!this.conversion) {
        this.clockFraction += dt;
        while (this.clockFraction >= 1) { this.clockFraction -= 1; this.clock = Math.max(0, this.clock - 1); }
      }
      for (const p of this.players) {
        p.stun = Math.max(0, p.stun - dt);
        p.react = Math.max(0, p.react - dt);
        p.immune = Math.max(0, p.immune - dt);
      }

      // Pass protection and open-field blocking are separate systems.
      if (this.pocketActive()) {
        for (const o of this.offense) if (o.pos !== "OL" && !o.protecting) o.blocking = false;
        if (this.ball.state === "air") this.updateThrowReaction(dt);   // non-targets block downfield (ai.js)
        this.updateOffense(dt);
        this.updatePocket(dt);
      } else {
        this.updateBlocking(dt);
        this.updateOffense(dt);
      }
      this.updateDefense(dt);
      this.separate();
      this.updateQbBalance(dt);

      // Run plays: the QB hands off on his own once the back reaches him.
      if (this.play.type === "run" && this.ball.state === "qb" && !this.carrier && !this.wrap) {
        this.handoffTimer -= dt;
        if (this.handoffTimer <= 0) this.handoff();
      }

      if (this.ball.state === "qb") { this.ball.x = this.qb.x + 0.5; this.ball.y = this.qb.y; this.ball.z = 1; }
      if (this.ball.state === "air") this.updatePass(dt);
      if (this.state !== "live") return;
      if (this.ball.state === "qb" && this.qb.x > this.ballOn + 0.3) {
        this.giveBallTo(this.qb, "scramble"); this.aim = null;
        this.message = "QB is running!";
      }
      if (this.carrier) {
        this.ball.x = this.carrier.x + 0.4; this.ball.y = this.carrier.y; this.ball.z = 0.8;
        this.checkCarrier(dt);
      } else if (this.ball.state === "qb") {
        this.checkSack(dt);
      }
    }

    inputVector() {
      const k = this.keys;
      return {
        x: (k.has("d") || k.has("arrowright") ? 1 : 0) - (k.has("a") || k.has("arrowleft") ? 1 : 0),
        y: (k.has("s") || k.has("arrowdown") ? 1 : 0) - (k.has("w") || k.has("arrowup") ? 1 : 0)
      };
    }

    updateOffense(dt) {
      const input = this.inputVector();
      // Quarterback in the pocket: drops back on his own until you take over.
      if (this.carrier !== this.qb) {
        if (this.ball.state === "qb") this.moveQuarterback(input, dt);
        else drive(this.qb, 0, 0, dt);
      }
      if (this.carrier) this.moveCarrier(this.carrier, input, dt);

      const pocket = this.pocketActive();
      for (const p of this.offense) {
        if (p === this.qb || p === this.carrier || p.blocking || (pocket && p.pos === "OL")) continue;
        if (this.ball.state === "air" && this.pass.hawks.includes(p)) {
          const left = Math.max(0.05, this.pass.time - this.pass.t);
          const need = Math.hypot(this.pass.tx - p.x, this.pass.ty - p.y) / left;
          // Stay on route early, then break to the ball.
          if (this.pass.t < 0.15 && p.route && !p.drill) runRoute(p, dt);
          else seek(p, this.pass.tx, this.pass.ty, dt, clamp(need * 1.08, 1.5, p.speed * 1.05), false);
        } else if (p.protecting && pocket) continue;       // handled by the pocket
        else if (p.route) {
          if (this.shouldScrambleDrill(p)) this.scrambleDrill(p, dt);
          else runRoute(p, dt);
        } else drive(p, 0, 0, dt);
      }
    }

    moveQuarterback(input, dt) {
      const qb = this.qb;
      if (input.x || input.y) {
        this.dropback = null;
        const l = Math.hypot(input.x, input.y);
        // Backpedaling is slower than stepping up or sliding.
        const top = qb.speed * (this.isScrambling() ? TUNING.scrambleBoost : 1) * (this.wrap ? TUNING.tackleDrag : 1);
        const vx = input.x / l * top * (input.x < 0 ? 0.65 : 1);
        drive(qb, vx, input.y / l * top, dt);
      } else if (this.dropback) {
        if (this.dropDelay > 0) { this.dropDelay -= dt; drive(qb, 0, 0, dt); }      // selling the run fake
        else {
          seek(qb, this.dropback.x, this.dropback.y, dt, qb.speed * this.dropSpeed);
          if (dist(qb, this.dropback) < 0.15) this.dropback = null;
        }
      } else drive(qb, 0, 0, dt);
      qb.x = Math.max(-9, qb.x);
      qb.y = clamp(qb.y, 1, FIELD_W - 1);
    }

    // When a play drags on, finished receivers keep working to get open.
    shouldScrambleDrill(p) {
      const r = p.route;
      if (this.ball.state !== "qb" || this.play.type !== "pass" || this.playTime < 2.8) return false;
      const finished = r.index >= r.pts.length;
      return !!p.drill || (finished && (r.sit || p.x > 104 || this.playTime > 4.2));
    }

    scrambleDrill(p, dt) {
      if (!p.drill || p.drill.time <= 0 || dist(p, p.drill) < 0.8) {
        // Try a few nearby spots and move to the one farthest from any defender.
        let best = null;
        for (let i = 0; i < 7; i++) {
          const spot = {
            x: clamp(p.x + rand(-6, 7), this.ballOn + 2, 108),
            y: clamp(p.y + rand(-8, 8) + (this.qb.y - MID) * 0.15, 3, FIELD_W - 3)
          };
          const room = Math.min(...this.defense.map(d => dist(d, spot)));
          if (!best || room > best.room) best = { ...spot, room };
        }
        p.drill = { x: best.x, y: best.y, time: rand(0.9, 1.5) };
      }
      p.drill.time -= dt;
      seek(p, p.drill.x, p.drill.y, dt, p.speed * 0.85);
    }

    moveCarrier(p, input, dt) {
      p.jukeTime = Math.max(0, p.jukeTime - dt);
      p.jukeCooldown = Math.max(0, p.jukeCooldown - dt);
      p.slow = Math.max(0, p.slow - dt);
      p.grace = Math.max(0, p.grace - dt);
      const speed = p.speed * TUNING.carrierSpeed * (p.slow > 0 ? 0.6 : 1) * (this.wrap ? TUNING.tackleDrag : 1) *
        (p === this.qb && this.isScrambling() ? TUNING.scrambleBoost : 1) * (p === this.qb && p.how === "handoff" ? TUNING.keeperBoost * (this.play.sneak ? 0.6 : 1) : 1);
      // With nobody in front of him, a carrier hits another gear.
      const daylight = p.x > this.ballOn + 3 && !this.defense.some(d => d.stun <= 0 && !d.engaged &&
        d.x > p.x - 0.5 && dist(d, p) < TUNING.openFieldRange);
      p.open = clamp((p.open || 0) + (daylight ? dt * 1.8 : -dt * 2.5), 0, 1);
      const gear = 1 + TUNING.openFieldBoost * p.open;
      if (p.diveTime > 0) {
        p.diveTime -= dt;
        p.vx = p.speed * 1.3; p.vy *= 0.9;
        p.x += p.vx * dt; p.y += p.vy * dt;
        return;
      }
      // Ball carriers run forward on their own. Keys steer.
      let vx = 1, vy = 0;
      if (input.y) { vy = input.y * 0.78; vx = 0.64; }
      if (input.x < 0) { vx = -0.55; vy = input.y * 0.7; }
      if (input.x > 0) vx = input.y ? 0.75 : 1.04;
      if (p.burst && p.burst.time > 0) {
        p.burst.time -= dt;
        if (!input.x && !input.y) {
          vy = clamp((p.burst.y - p.y) / 2.5, -0.9, 0.9);
          vx = Math.sqrt(1 - vy * vy);
        }
      }
      if (p.jukeTime > 0) {
        p.vx = speed * 0.55; p.vy = p.jukeDir * 10;
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.step += speed * dt;
        return;
      }
      drive(p, vx * speed * gear, vy * speed * gear, dt);
    }

    // Blockers pick a defender, get in the way, and eventually get beaten.
    updateBlocking(dt) {
      const afterThrow = this.ball.state === "air";
      const runner = this.carrier;
      const claimed = new Set();
      for (const o of this.offense) {
        o.blocking = false;
        if (o === this.qb || o === runner || o.stun > 0) continue;
        const isLineman = o.pos === "OL";
        const blocksNow = isLineman || o.assignment === "block" || (runner && o !== runner);
        if (!blocksNow) continue;

        let target = o.mark;
        const valid = d => d && d.stun <= 0 && d.immune <= 0 && !claimed.has(d) && d !== this.readDef;
        const range = this.play.type === "run" ? 11 : isLineman ? 8 : 7;
        if (!valid(target) || dist(o, target) > range) {
          const focus = runner || (isLineman ? this.qb : o);
          const options = this.defense.filter(d => valid(d) && dist(o, d) < range &&
            (!runner || d.x > runner.x - 2));
          // Linemen take the closest threat to their gap; others the closest to the ball.
          const score = d => isLineman && !runner
            ? Math.abs(d.y - o.y) * 1.6 + dist(d, focus) + (d.job === "rush" ? 0 : 12)
            : dist(o, d) + dist(d, focus) * 0.5;
          target = options.sort((a, b) => score(a) - score(b))[0] || null;
          o.mark = target;
        }
        // In pass protection, don't chase anyone who isn't coming.
        const passPro = !runner && this.play.type === "pass" && isLineman;
        if (passPro && target && target.job !== "rush") target = null;
        if (!target) {
          if (isLineman) {
            o.blocking = true;
            if (passPro) seek(o, this.ballOn - 2.2, o.y, dt);
            else if (runner) seek(o, Math.max(o.x, Math.min(runner.x + 4, this.ballOn + 7)), o.y, dt);
            else if (!afterThrow) seek(o, this.ballOn + 1.5, o.y, dt);
            else drive(o, 0, 0, dt);
          }
          continue;
        }
        claimed.add(target);
        o.blocking = true;
        const focus = runner || this.qb;
        const fx = focus.x - target.x, fy = focus.y - target.y, fl = Math.hypot(fx, fy) || 1;
        // Stand between the defender and the ball.
        seek(o, target.x + fx / fl * 0.8, target.y + fy / fl * 0.8, dt, o.speed, false);
        if (dist(o, target) < 1.35) {
          if (target.engaged !== o) {
            target.engaged = o;
            // How long this block holds, in seconds.
            const running = runner && runner.how === "handoff";
            const hold = o.pos === "OL"
              ? (running ? rand(...TUNING.runHold) * (this.crease ? 1.6 : target.pos === "LB" ? TUNING.climbHold : 1)
                : rand(1.4, 4.2))
              : (running ? rand(0.5, 1.5) : rand(0.2, 0.8));
            target.engageTime = hold;
          }
        }
      }
      for (const d of this.defense) {
        const o = d.engaged;
        if (!o) continue;
        if (!o.blocking || o.mark !== d || dist(o, d) > 2) { d.engaged = null; continue; }
        d.engageTime -= dt;
        if (d.engageTime <= 0) {             // block shed
          d.engaged = null; d.immune = 1.3; o.stun = 0.9; o.mark = null; o.vx = o.vy = 0;
        }
      }
    }

    updateDefense(dt) {
      const runner = this.carrier;
      const pocket = this.pocketActive();
      if (pocket) this.assignPlasters();
      for (const d of this.defense) {
        if (this.wrap && d === this.wrap.def) continue;   // hanging onto the carrier
        // The pocket moves pass rushers; unblocked ones may still react to a throw.
        if (pocket && d.job === "rush" && (this.ball.state === "qb" || d.engaged)) continue;
        if (d.stun > 0) { d.vx *= 0.85; d.vy *= 0.85; continue; }
        if (d.engaged) {
          // Locked up: only slow progress toward the ball.
          const f = runner || this.qb;
          const dx = f.x - d.x, dy = f.y - d.y, l = Math.hypot(dx, dy) || 1;
          // On handoffs the blockers win the push and drive defenders back.
          const push = this.ball.state === "air" ? 0
            : runner?.how === "handoff" ? -1.1
            : (d.job === "rush" ? 0.65 : 0.3);
          d.vx = dx / l * push; d.vy = dy / l * push;
          // ...and wall them off from the running lane.
          if (runner?.how === "handoff") {
            const lane = this.runLane;
            if (this.play.type === "run" && Math.abs(d.y - lane) < 4) d.vy += d.y >= lane ? 1.6 : -1.6;
          }
          d.x += d.vx * dt; d.y += d.vy * dt;
          continue;
        }
        if (runner) {
          if (d.react > 0) { this.assignmentMove(d, dt); continue; }
          this.pursue(d, runner, dt);
          continue;
        }
        if (this.ball.state === "air") {
          d.ballReact -= dt;
          const p = this.pass, left = p.time - p.t;
          const reach = Math.hypot(p.tx - d.x, p.ty - d.y);
          if (d.ballReact <= 0 && reach < d.speed * (left + 0.5)) seek(d, p.tx, p.ty, dt, d.speed * 0.96, false);
          else if (d.ballReact <= 0) this.converge(d, dt);               // everyone else rallies to the ball (ai.js)
          else if (d.job === "rush") seek(d, this.qb.x, this.qb.y, dt, d.speed * 0.6);
          else this.assignmentMove(d, dt);
          continue;
        }
        this.assignmentMove(d, dt);
      }
    }

    // On long plays, zone defenders each pick up a receiver instead of guarding grass.
    assignPlasters() {
      for (const d of this.defense) d.plaster = null;
      const scrambling = Math.abs(this.qb.y - MID) > 8;
      if (this.ball.state !== "qb" || (this.playTime < 3.2 && !scrambling)) return;
      const taken = new Set(this.defense.filter(d => d.job === "man").map(d => d.mark));
      const open = this.receivers.filter(r => !taken.has(r) && !r.protecting && r.x > this.ballOn - 1);
      for (const d of this.defense.filter(d => d.job === "zone" && !d.zone.deep)) {
        const r = open.filter(o => dist(d, o) < 16).sort((a, b) => dist(d, a) - dist(d, b))[0];
        if (!r) continue;
        d.plaster = r; open.splice(open.indexOf(r), 1);
      }
    }

    // Pass rushers go for the ball. Everyone else stays in coverage until
    // someone actually crosses the line of scrimmage or the ball is thrown.
    assignmentMove(d, dt) {
      // Run fakes pull linebackers and safeties toward the line of scrimmage.
      if (d.bite > 0 && !this.carrier && this.ball.state === "qb") {
        d.bite -= dt;
        return seek(d, this.ballOn + 1.4, d.y, dt, d.speed * 0.6, false);
      }
      // The end who is being read either crashes down at the back or stays home.
      if (d.reading && !this.carrier && this.ball.state === "qb") {
        if (d.reading.crash) return seek(d, this.ballOn - 3.5, MID - 1.3, dt, d.speed, false);
        return seek(d, this.ballOn + 0.8, d.y, dt, d.speed * 0.5, false);
      }
      // A defender who shot his gap heads straight into the backfield.
      if (d.shoot && !this.carrier && this.ball.state === "qb") return seek(d, this.rb.x, this.rb.y, dt, d.speed, false);
      if (d.job === "rush") {
        if (d.react > 0 && this.playTime < 0.3) return;
        return seek(d, this.qb.x, this.qb.y, dt, d.speed, false);
      }
      if (d.job === "man") {
        const m = d.mark;
        // Cushion closes as the play develops.
        const cushion = Math.max(0.2, d.cushion - this.playTime * 1.2);
        const lead = this.manAim(d, m);
        let tx = lead.x + cushion, ty = lead.y;
        if (m.x < this.ballOn - 1) tx = Math.max(this.ballOn + 4, tx);   // don't chase into the backfield
        if (d.hip > 0) { d.hip -= dt; return seek(d, tx, ty, dt, d.speed * 0.35, false); }   // beaten on the break
        return seek(d, tx, ty, dt, d.speed, false);
      }
      if (d.lock && this.playTime > 0.4) return seek(d, d.lock.x + d.lock.vx * 0.15 + 0.9, d.lock.y + d.lock.vy * 0.15, dt, d.speed * 0.95, false);
      if (d.plaster) {
        const m = d.plaster;
        return seek(d, m.x + m.vx * 0.15 + 0.8, m.y + m.vy * 0.15, dt, d.speed * 0.95, false);
      }
      const z = d.zone;
      if (z.deep) {
        const threats = this.receivers.filter(r => Math.abs(r.y - z.y) < 12);
        const deepest = threats.sort((a, b) => b.x - a.x)[0];
        const tx = Math.min(108, Math.max(z.x, deepest ? deepest.x + 3.5 : z.x));
        const ty = deepest && deepest.x > z.x - 7 ? z.y * 0.35 + deepest.y * 0.65 : z.y;
        return seek(d, tx, ty, dt);
      }
      const inZone = this.receivers
        .filter(r => r.x > this.ballOn - 1 && Math.hypot(r.x - z.x, r.y - z.y) < 9)
        .sort((a, b) => dist(d, a) - dist(d, b))[0];
      if (inZone) return seek(d, inZone.x + 1, inZone.y * 0.8 + z.y * 0.2, dt);
      return seek(d, z.x, z.y, dt, d.speed * 0.75);
    }

    // Keep bodies from stacking on top of each other.
    separate() {
      const ps = this.players, min = 0.95;
      for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
        const a = ps[i], b = ps[j];
        if (a === this.carrier || b === this.carrier) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d >= min || d === 0) continue;
        const push = (min - d) / 2 / d;
        a.x -= dx * push; a.y -= dy * push; b.x += dx * push; b.y += dy * push;
      }
    }

    updatePass(dt) {
      const p = this.pass;
      p.t += dt;
      const u = Math.min(1, p.t / p.time);
      this.ball.x = p.sx + (p.tx - p.sx) * u;
      this.ball.y = p.sy + (p.ty - p.sy) * u;
      this.ball.z = 2 * (1 - u) + u + 4 * p.peak * u * (1 - u);
      // Rushers can bat the ball down right out of the quarterback's hand.
      if (p.t < 0.3) for (const d of this.defense) {
        if (d.pos !== "DL" || p.tipped.has(d) || this.ball.z > 2.8 || dist(d, this.ball) > 1) continue;
        p.tipped.add(d);
        if (Math.random() < (d.engaged ? 0.04 : 0.18)) return this.incomplete("Batted down at the line!");
      }
      if (u >= 1) this.resolvePass();
    }

    nearest(list, point) {
      return list.reduce((a, b) => dist(a, point) < dist(b, point) ? a : b);
    }

    resolvePass() {
      const spot = { x: this.pass.tx, y: this.pass.ty };
      if (spot.y < 0 || spot.y > FIELD_W || spot.x > 110 || spot.x < -10) return this.incomplete("Pass sails out of bounds.");
      const rec = this.nearest(this.receivers, spot), def = this.nearest(this.defense, spot);
      const rd = dist(rec, spot), dd = dist(def, spot);
      // Deep balls are harder to haul in, and give defenders time to get a hand on them.
      const depth = spot.x - this.ballOn;
      const deep = clamp((depth - TUNING.deepFrom) / (TUNING.deepFull - TUNING.deepFrom), 0, 1);
      const receiverThere = rd < 1.8;
      const defenderThere = dd < 1.5 + deep * TUNING.deepContestReach && def.stun <= 0;
      const roll = Math.random();
      if (receiverThere && !defenderThere) {
        const odds = (rd < 1.1 ? TUNING.catchClean : TUNING.catchStretch) * (1 - deep * TUNING.deepOpenPenalty);
        if (roll < odds) return this.catchPass(rec);
        return this.incomplete(deep > 0.4 ? "Off his fingertips!" : "Dropped!");
      }
      if (receiverThere && defenderThere) {
        const edge = dd - rd;                       // positive = receiver has position
        const catchOdds = clamp(TUNING.catchContested + edge * 0.28 - deep * TUNING.deepContestPenalty - (def.sk.ball - 1) * 0.08, 0.15, 0.88);
        if (roll < catchOdds) return this.catchPass(rec);
        if (roll > 1 - clamp((0.07 - edge * 0.09) * def.sk.ball, 0.015, 0.18)) return this.intercept(def);
        return this.incomplete("Broken up!");
      }
      if (defenderThere) return roll < (dd < 0.9 ? 0.46 : 0.21) * def.sk.ball ? this.intercept(def) : this.incomplete("Knocked away.");
      return this.incomplete("Incomplete pass.");
    }

    catchPass(rec) {
      // Both feet must be in bounds and inside the end line.
      if (rec.y < 0 || rec.y > FIELD_W || rec.x > 110) return this.incomplete("Caught out of bounds.");
      this.stats.completions++;
      this.giveBallTo(rec, "catch");
      rec.grace = 0.18;
      this.message = "CAUGHT! W/S steer, SPACE dive.";
    }

    intercept(def) {
      const spot = Math.round(def.x);
      const oppStart = spot >= 100 ? 20 : clamp(100 - spot, 1, 99);
      this.ball.state = "dead";
      if (this.conversion) return this.finishConversion(false, "Intercepted on the conversion.");
      this.finish("INTERCEPTED!", `${def.pos} #${def.num} picks it off.`, { type: "opp", start: oppStart });
    }

    incomplete(reason) {
      this.ball.state = "dead";
      if (this.conversion) return this.finishConversion(false, reason);
      this.advanceDown(this.ballOn, "INCOMPLETE", reason, false);
    }

    checkCarrier(dt) {
      const c = this.carrier;
      if (c.x >= 100) return this.touchdown();
      if (c.y < 0 || c.y > FIELD_W) return this.downed("OUT OF BOUNDS", false);
      if (c.diveTime !== 0 && c.diveTime <= 0) return this.downed("DIVES AHEAD", true);
      if (this.wrap) return this.updateWrap(dt);
      if (c.grace > 0) return;                  // a beat to secure the catch
      for (const d of this.defense) {
        if (d.stun > 0) continue;
        const reach = d.engaged ? 0.6 : TUNING.tackleRadius;
        if (dist(d, c) > reach) continue;
        if (c.diveTime > 0) return this.downed("TACKLED", true);
        const deepMan = c.how === "handoff" && (d.pos === "S" || d.pos === "CB");
        const scrambler = c === this.qb && c.how !== "handoff";     // a designed keeper breaks tackles like a back
        const miss = c.jukeTime > 0 ? TUNING.jukeMiss : d.engaged ? 0.75 : scrambler ? 0.05
          : 0.13 + (deepMan ? TUNING.openFieldMiss : 0);
        if (Math.random() < (scrambler ? miss : this.tackleMiss(d, c, miss))) {
          d.stun = 0.95; d.engaged = null; c.slow = c.jukeTime > 0 || (deepMan && this.crease) ? 0 : 0.3;
          this.message = c.jukeTime > 0 ? "Juked him!" : "Broke a tackle!";
          continue;
        }
        return this.startWrap(d, false);
      }
    }

    checkSack(dt) {
      if (this.wrap) return this.updateWrap(dt);
      for (const d of this.defense) {
        // A blocker pushed into the QB's lap still leaves the rusher an arm free.
        if (d.engaged && d.rush && dist(d, this.qb) < 1.9 && Math.random() < 0.8 * dt) {
          return this.startWrap(d, true);
        }
        if (d.stun > 0 || d.engaged || dist(d, this.qb) > TUNING.tackleRadius) continue;
        if (Math.random() < 0.08) { d.stun = 0.9; this.message = "Escaped the rush!"; continue; }
        return this.startWrap(d, true);
      }
    }

    // A hit lands: the tackler grabs on and drags the carrier down over TUNING.tackleTime
    // instead of ending the play on contact. Extra defenders arriving speed it up.
    startWrap(def, sack) {
      this.wrap = { def, sack, t: TUNING.tackleTime, helpers: new Set() };
      this.aim = null;
      this.message = sack ? "Getting hit!" : "Wrapped up!";
    }

    updateWrap(dt) {
      const w = this.wrap, c = w.sack ? this.qb : this.carrier, d = w.def;
      w.t -= dt;
      const dx = c.x - d.x, dy = c.y - d.y, l = Math.hypot(dx, dy) || 1;
      if (l > 0.55) {
        const m = Math.min(l - 0.55, d.speed * 1.2 * dt);
        d.x += dx / l * m; d.y += dy / l * m;
      }
      d.vx = c.vx * 0.5; d.vy = c.vy * 0.5;
      for (const o of this.defense) {
        if (o === d || w.helpers.has(o) || o.stun > 0 || dist(o, c) > TUNING.tackleRadius) continue;
        w.helpers.add(o); w.t -= TUNING.gangTackleTime;
      }
      if (w.t > 0) return;
      this.wrap = null;
      if (w.sack) { this.carrier = this.qb; this.qb.how = "sack"; return this.downed("SACKED!", true); }
      this.downed("TACKLED", true);
    }

    downed(title, inBounds) {
      this.wrap = null;
      const c = this.carrier;
      if (c === this.qb && c.how !== "sack" && c.how !== "handoff" && c.x < this.ballOn) { c.how = "sack"; title = "SACKED!"; }
      if (this.conversion) return this.finishConversion(false, "Stopped short.");
      if (c.x <= 0) {
        this.awayScore += 2;
        return this.finish("SAFETY", "Tackled in your own end zone. AWAY +2.", { type: "opp", start: 35 });
      }
      const spot = clamp(Math.round(c.x), 1, 99);
      const gain = spot - this.ballOn;
      if (c.how === "catch") this.stats.passYards += gain;
      else if (c.how !== "sack") this.stats.rushYards += gain;
      const detail = gain > 0 ? `Gain of ${gain}.` : gain < 0 ? `Loss of ${-gain}.` : "No gain.";
      this.advanceDown(spot, title, detail, inBounds);
    }

    advanceDown(spot, title, detail, clockRuns) {
      this.scoutResult(spot - this.ballOn);
      if (spot >= this.firstDownAt) {
        this.down = 1; this.ballOn = spot; this.firstDownAt = Math.min(100, spot + 10);
        return this.finish(title, `${detail} FIRST DOWN!`, { type: "play" }, clockRuns);
      }
      if (this.down >= 4) {
        return this.finish("TURNOVER ON DOWNS", detail, { type: "opp", start: clamp(100 - spot, 1, 99) });
      }
      this.down++; this.ballOn = spot;
      this.finish(title, detail, { type: "play" }, clockRuns);
    }

    touchdown() {
      const c = this.carrier;
      this.ball.state = "carried";
      if (this.conversion) return this.finishConversion(true, "Two-point conversion is good!");
      const gain = 100 - this.ballOn;
      this.scoutResult(gain);
      if (c.how === "catch") this.stats.passYards += gain; else this.stats.rushYards += gain;
      this.score += 6;
      this.finish("TOUCHDOWN!", `#${c.num} takes it in. +6`, { type: "pat" });
    }

    finish(title, detail, next, clockRuns = false) {
      this.state = "over";
      this.stateTime = 0;
      this.aim = null;
      this.result = { title, detail };
      this.next = next;
      this.runningClock = clockRuns;
      this.message = `${title} ${detail}`;
    }

    advance() {
      if (this.state !== "over") return;
      const next = this.next;
      if (next.type === "pat") {
        this.state = "pat"; this.stateTime = 0;
        this.message = "K for the extra point, E to go for two.";
        return;
      }
      if (this.checkPeriodEnd()) return;
      if (next.type === "opp") return this.startOpponentDrive(next.start);
      this.lineUp(true);
    }

    // ---------- Conversions and kicks ----------
    goForTwo() {
      if (this.state !== "pat" || this.stateTime < TUNING.snapGuard) return;
      this.conversion = true;
      this.ballOn = 98; this.down = 1; this.firstDownAt = 100;
      this.lineUp(false);
      this.message = "Two-point try. Press E to snap.";
    }

    finishConversion(good, detail) {
      this.conversion = false;
      if (good) this.score += 2;
      this.ball.state = "dead";
      this.finish(good ? "+2!" : "NO GOOD", detail, { type: "opp", start: 25 });
    }

    fieldGoalDistance() { return 100 - this.ballOn + 17; }

    canKick() {
      const lateInHalf = (this.quarter === 2 || this.quarter === 4) && this.clock <= 15;
      return !this.conversion && (this.down === 4 || lateInHalf) && this.fieldGoalDistance() <= 58;
    }

    startKick(type) {
      if (type === "fg" && (this.state !== "ready" || !this.canKick())) return;
      if (type === "pat" && (this.state !== "pat" || this.stateTime < TUNING.snapGuard)) return;
      const distance = type === "pat" ? 33 : this.fieldGoalDistance();
      // Longer kicks have a smaller sweet spot and a faster needle.
      const window = clamp(0.78 - (distance - 20) * 0.015, 0.14, 0.8);
      this.kick = { type, distance, window, speed: 2.4 + distance * 0.035, t: 0, needle: 0, struck: false, flight: 0 };
      this.state = "kick"; this.stateTime = 0;
      this.message = `${distance}-yard kick. Press E when the needle is in the green.`;
    }

    strikeKick() {
      const k = this.kick;
      if (!k || k.struck || this.stateTime < TUNING.snapGuard) return;
      k.struck = true;
      k.good = Math.abs(k.needle) <= k.window;
      if (k.type === "fg") this.tickClock(4);
    }

    updateKick(dt) {
      const k = this.kick;
      if (!k.struck) { k.t += dt; k.needle = Math.sin(k.t * k.speed); return; }
      k.flight += dt;
      if (k.flight < 1.1) return;
      this.ball.state = "dead";
      if (k.type === "pat") {
        if (k.good) this.score += 1;
        return this.finish(k.good ? "EXTRA POINT +1" : "MISSED PAT", "Kicking off.", { type: "opp", start: 25 });
      }
      if (k.good) {
        this.score += 3;
        return this.finish("FIELD GOAL! +3", `Good from ${k.distance} yards.`, { type: "opp", start: 25 });
      }
      this.finish("NO GOOD", `Missed from ${k.distance} yards.`, { type: "opp", start: clamp(100 - this.ballOn + 7, 20, 99) });
    }

    punt() {
      if (this.state !== "ready" || this.down !== 4 || this.conversion) return;
      const yards = Math.round(rand(37, 50));
      const landing = this.ballOn + yards;
      this.tickClock(7);
      this.finish("PUNT", landing >= 100 ? "Touchback." : `${yards} yards.`,
        { type: "opp", start: landing >= 100 ? 20 : 100 - landing });
    }

    // ---------- Clock and the other team ----------
    tickClock(seconds) {
      this.clock -= seconds;
      // Quarters 1 and 3 roll over; the end of a half is handled between plays.
      while (this.clock <= 0 && (this.quarter === 1 || this.quarter === 3)) {
        this.quarter++; this.clock += QUARTER_SECONDS;
      }
      this.clock = Math.max(0, this.clock);
    }

    // Returns true if it changed the game state.
    checkPeriodEnd() {
      if (this.clock > 0) return false;
      if (this.quarter === 1 || this.quarter === 3) { this.quarter++; this.clock = QUARTER_SECONDS; return false; }
      if (this.quarter === 2) {
        this.quarter = 3; this.clock = QUARTER_SECONDS; this.runningClock = false;
        this.startOpponentDrive(25, "HALFTIME. AWAY receives the kickoff.");
        return true;
      }
      this.state = "final"; this.stateTime = 0;
      this.message = this.score > this.awayScore ? "You win!" : this.score < this.awayScore ? "You lose." : "It's a tie.";
      return true;
    }

    // You only play offense, so the away team's possession is simulated.
    // The away team has the ball: the drive plays out play by play (ai.js).
    startOpponentDrive(start, intro = "") { this.simOpponentDrive(start, intro); }

    finishOpponentDrive() {
      if (this.state !== "drive") return;
      const start = this.drive.userStart;
      this.down = 1; this.ballOn = start; this.firstDownAt = Math.min(100, start + 10);
      this.runningClock = false;
      if (this.clock <= 0 && this.quarter === 2) {
        // The half ran out during their drive, so AWAY still opens the 3rd quarter.
        this.checkPeriodEnd();
        return;
      }
      if (this.checkPeriodEnd()) return;
      this.lineUp(false);
    }

    // ---------- HUD text ----------
    getDownText() {
      if (this.conversion || this.state === "pat") return "CONVERSION";
      const ord = ["1ST", "2ND", "3RD", "4TH"][Math.min(3, this.down - 1)];
      const toGo = this.firstDownAt >= 100 ? "GOAL" : this.firstDownAt - this.ballOn;
      return `${ord} & ${toGo}`;
    }

    getYardText() {
      if (this.ballOn === 50) return "MIDFIELD";
      return this.ballOn < 50 ? `OWN ${this.ballOn}` : `OPP ${100 - this.ballOn}`;
    }

    getHint() {
      switch (this.state) {
        case "ready": {
          let hint = this.menu.open ? "←/→ OFFENSE  •  ↑/↓ PLAY  •  1-0 QUICK PICK  •  F FLIP  •  E SELECT" : "E: SNAP  •  Q: PLAYBOOK  •  F: FLIP PLAY";
          if (this.down === 4 && !this.conversion) hint += "  •  P: PUNT";
          if (this.canKick()) hint += `  •  K: ${this.fieldGoalDistance()}-YD FIELD GOAL`;
          return hint;
        }
        case "live":
          if (this.carrier) return this.carrier === this.qb
            ? "RUNNING:  W/S STEER  •  A SLOW  •  SHIFT: SCRAMBLE  •  SPACE DIVE"
            : "RUNNING:  W/S STEER  •  A SLOW  •  SPACE DIVE";
          if (this.ball.state === "air") return "BALL IN THE AIR";
          if (this.play.rpo) return "RPO:  CLICK TO THROW NOW  •  OR WAIT FOR THE HANDOFF";
          if (this.play.type === "run") return this.play.read ? "READ OPTION  •  CLICK TO THROW  •  WASD: MOVE" : "HANDOFF COMING  •  CLICK TO THROW";
          return `MOUSE: AIM  •  CLICK: THROW  •  WASD: MOVE  •  SHIFT: SCRAMBLE`;
        case "over": return "E: CONTINUE";
        case "pat": return "K: EXTRA POINT  •  E: GO FOR TWO";
        case "kick": return "E: KICK";
        case "drive": return "E: TAKE THE FIELD";
        default: return "E: NEW GAME";
      }
    }
  }

  window.FootballCore = { PLAYS, FORMATIONS, OFFENSES, QUICK, ROUTES, buildRoute, layout, playNamed, MID, FIELD_W, clamp, dist, rand, drive, seek, TUNING };
  window.FootballGame = FootballGame;
  window.FIELD_W = FIELD_W;
})();
