// Canvas rendering only: this file does not decide gameplay outcomes.
(() => {
  const W = 960, H = 540;
  const SX = 15, SY = 8.8;                  // pixels per yard (long, wide)
  const TOP = (H - FIELD_W * SY) / 2;
  const VIEW = W / SX;                      // yards of field visible at once

  const TEAMS = {
    off: { jersey: "#3978d6", trim: "#f5f5ef", helmet: "#f2d45c", pants: "#e8ecf2" },
    def: { jersey: "#d94f45", trim: "#fff1ea", helmet: "#2b2f38", pants: "#d8cfc4" }
  };

  class GameRenderer {
    constructor(canvas, game) {
      this.canvas = canvas; this.ctx = canvas.getContext("2d"); this.game = game;
      this.camX = 0;
    }

    // World (yards) <-> screen (pixels)
    sx(x) { return (x - this.camX) * SX; }
    sy(y) { return TOP + y * SY; }
    toWorld(px, py) { return { x: px / SX + this.camX, y: (py - TOP) / SY }; }

    updateCamera(dt) {
      const g = this.game;
      let focus = g.state === "live" || g.state === "over" ? g.ball.x : g.ballOn;
      // Hold the camera still on the pocket so aiming stays steady.
      if (g.state === "live" && g.ball.state === "qb") focus = Math.min(g.ballOn, g.qb.x + 11);
      else if (g.state === "live" && g.ball.state === "air") focus = Math.max(g.ball.x, g.ballOn);
      const lead = g.ball.state === "carried" && g.state === "live" ? 22 : 18;
      const target = Math.max(-12, Math.min(112 - VIEW, focus - lead));
      // Cut straight to a new formation, otherwise glide.
      if (g.state === "ready" && g.stateTime < 0.05) this.camX = target;
      else this.camX += (target - this.camX) * Math.min(1, dt * 5);
    }

    draw(dt = 1 / 60) {
      const c = this.ctx, g = this.game;
      this.updateCamera(dt);
      c.imageSmoothingEnabled = false;
      this.drawField();
      this.drawMarkers();
      if (g.state === "ready") this.drawRoutes();

      const showBall = g.ball.state !== "dead";
      // Players lower on the screen are drawn in front.
      for (const p of [...g.players].sort((a, b) => a.y - b.y)) this.drawPlayer(p);
      if (g.state === "ready") this.drawReceiverTags();
      if (showBall) this.drawBall();
      if (g.aim && g.canThrow()) this.drawAim();
      if (g.pass && g.ball.state === "air") this.drawTarget(g.pass.tx, g.pass.ty);
      this.drawOverlay();
    }

    drawField() {
      const c = this.ctx;
      c.fillStyle = "#1a2a22"; c.fillRect(0, 0, W, H);
      this.drawCrowd(0, TOP - 8);
      this.drawCrowd(H - TOP + 8, H);
      const top = this.sy(0), height = FIELD_W * SY;

      // Alternating five-yard turf stripes.
      for (let x = 0; x < 100; x += 5) {
        c.fillStyle = (x / 5) % 2 ? "#33804a" : "#2c7342";
        c.fillRect(Math.floor(this.sx(x)), top, Math.ceil(5 * SX) + 1, height);
      }
      this.drawEndZone(-10, "#245494", "HOME", -Math.PI / 2);
      this.drawEndZone(100, "#9a352f", "AWAY", Math.PI / 2);

      c.fillStyle = "rgba(240,247,228,.85)";
      for (let x = 0; x <= 100; x += 5) c.fillRect(Math.round(this.sx(x)) - 1, top, x % 100 === 0 ? 4 : 2, height);
      // One-yard hash marks.
      for (let x = 1; x < 100; x++) {
        const px = Math.round(this.sx(x));
        for (const y of [1, FIELD_W / 2 - 4, FIELD_W / 2 + 4, FIELD_W - 1]) c.fillRect(px, this.sy(y) - 3, 1, 6);
      }
      c.font = "bold 20px monospace"; c.textAlign = "center";
      for (let x = 10; x < 100; x += 10) {
        const n = String(50 - Math.abs(50 - x));
        c.fillText(n, this.sx(x), this.sy(9)); c.fillText(n, this.sx(x), this.sy(FIELD_W - 7));
      }
      c.textAlign = "left";
      // Sidelines.
      const left = this.sx(-10), width = 120 * SX;
      c.fillRect(left, top - 4, width, 4); c.fillRect(left, top + height, width, 4);
      this.drawGoalPost(-10); this.drawGoalPost(110);
    }

    drawCrowd(from, to) {
      const c = this.ctx, colors = ["#d8c3a5", "#6d8fc7", "#c76d62", "#d9d36a", "#8f9a93"];
      const offset = Math.floor(this.camX * SX * 0.6);
      for (let row = from + 3; row < to - 3; row += 8) {
        for (let i = Math.floor(offset / 9) - 1; i < (offset + W) / 9 + 1; i++) {
          const seed = Math.abs((i * 73 + Math.floor(row) * 31) % 101);
          if (seed % 4 === 0) continue;
          c.fillStyle = colors[seed % colors.length];
          c.fillRect(i * 9 - offset, row, 4, 4);
        }
      }
    }

    drawEndZone(x, color, label, angle) {
      const c = this.ctx;
      c.fillStyle = color; c.fillRect(this.sx(x), this.sy(0), 10 * SX, FIELD_W * SY);
      c.save();
      c.translate(this.sx(x + 5), this.sy(FIELD_W / 2)); c.rotate(angle);
      c.fillStyle = "rgba(255,255,255,.75)"; c.font = "bold 44px monospace";
      c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(label, 0, 0);
      c.restore();
    }

    drawGoalPost(x) {
      const c = this.ctx, px = Math.round(this.sx(x)), a = this.sy(FIELD_W / 2 - 3.1), b = this.sy(FIELD_W / 2 + 3.1);
      c.fillStyle = "#f4d45d";
      c.fillRect(px - 3, a, 6, b - a);
      c.fillRect(px - 3, a - 34, 6, 34); c.fillRect(px - 3, b - 34, 6, 34);
    }

    drawMarkers() {
      const c = this.ctx, g = this.game;
      if (g.state === "drive" || g.state === "final") return;
      const line = (x, color) => { c.fillStyle = color; c.fillRect(Math.round(this.sx(x)) - 1, this.sy(0), 3, FIELD_W * SY); };
      // Keep showing the old markers until the next formation lines up.
      if (g.state === "ready" || g.state === "live") this.marks = { los: g.ballOn, first: g.firstDownAt };
      if (!this.marks) return;
      line(this.marks.los, "#58a6ff");
      if (this.marks.first < 100) line(this.marks.first, "#ffd83d");
    }

    drawRoutes() {
      const c = this.ctx, g = this.game;
      c.save();
      c.lineWidth = 2; c.setLineDash([5, 5]);
      for (const r of g.receivers) {
        if (!r.route) continue;
        const pts = [[r.x, r.y], ...r.route.pts];
        c.strokeStyle = r.assignment === "mesh" ? "rgba(255,216,61,.9)" : "rgba(255,255,255,.55)";
        c.beginPath();
        pts.forEach(([x, y], i) => i ? c.lineTo(this.sx(x), this.sy(y)) : c.moveTo(this.sx(x), this.sy(y)));
        c.stroke();
      }
      // Run lane for the runner (the back, the jet man, or the quarterback on a keeper).
      if (g.play.type === "run") {
        const gapY = g.runLane, f = g.formation, p = g.play;
        const from = p.keep ? [g.ballOn - f.qb, FIELD_W / 2] : p.jet ? [g.ballOn - Math.max(2.6, f.qb - 0.9), FIELD_W / 2 + 0.8]
          : [g.ballOn - (f.uc ? 2.9 : 4.6), FIELD_W / 2 - (f.uc ? 0.9 : 1.3)];
        c.strokeStyle = "rgba(255,216,61,.9)"; c.lineWidth = 3;
        c.beginPath(); c.moveTo(this.sx(from[0]), this.sy(from[1]));
        c.lineTo(this.sx(g.ballOn), this.sy(gapY)); c.lineTo(this.sx(g.ballOn + 9), this.sy(gapY)); c.stroke();
        if (p.read) {                                  // the keeper side of the read
          const keepY = Math.max(3, Math.min(FIELD_W - 3, 2 * FIELD_W / 2 - gapY));
          c.strokeStyle = "rgba(255,255,255,.7)"; c.lineWidth = 2;
          c.beginPath(); c.moveTo(this.sx(g.ballOn - f.qb), this.sy(FIELD_W / 2));
          c.lineTo(this.sx(g.ballOn), this.sy(keepY)); c.lineTo(this.sx(g.ballOn + 8), this.sy(keepY)); c.stroke();
        }
      }
      if (g.play.boot) {                               // the roll-out path
        const dir = g.flip ? -1 : 1;
        c.strokeStyle = "rgba(255,255,255,.7)"; c.lineWidth = 2;
        c.beginPath(); c.moveTo(this.sx(g.ballOn - g.formation.qb), this.sy(FIELD_W / 2));
        c.lineTo(this.sx(g.ballOn - 4.5), this.sy(FIELD_W / 2 + dir * 6.5)); c.stroke();
      }
      c.restore();
    }

    drawReceiverTags() {
      const c = this.ctx;
      c.font = "bold 10px monospace"; c.textAlign = "center";
      for (const r of this.game.receivers) {
        c.fillStyle = "#0b120e"; c.fillRect(this.sx(r.x) - 20, this.sy(r.y) - 5, 11, 12);
        c.fillStyle = "#b8ed75"; c.fillText(r.role === "RB" ? "R" : r.role, this.sx(r.x) - 14.5, this.sy(r.y) + 4);
      }
      c.textAlign = "left";
    }

    drawPlayer(p) {
      const c = this.ctx, g = this.game, team = TEAMS[p.team];
      const x = Math.round(this.sx(p.x)), y = Math.round(this.sy(p.y));
      if (x < -20 || x > W + 20) return;
      const speed = Math.hypot(p.vx, p.vy);
      const running = g.state === "live" && (speed > 0.8 || (g.pocketActive() && (p.engaged || p.mark?.engaged === p)));
      const stride = running ? (Math.floor(p.step * 1.4) % 2 ? 3 : -3) : 0;
      const down = p === g.carrier && g.state === "over" && g.next?.type !== "pat";

      if (p === g.controlled()) {
        c.strokeStyle = "#ffe45c"; c.lineWidth = 2;
        c.beginPath(); c.ellipse(x, y + 8, 13, 6, 0, 0, Math.PI * 2); c.stroke();
      }
      c.fillStyle = "rgba(0,0,0,.28)"; c.fillRect(x - 8, y + 7, 17, 4);
      c.save();
      c.translate(x, y);
      if (down || p.diveTime > 0) { c.translate(0, 4); c.rotate(Math.PI / 2 * (p.team === "off" ? 1 : -1)); }
      else if (p.stun > 0.3 && p.team === "def") c.rotate(0.6);
      const px = (dx, dy, w, h, color) => { c.fillStyle = color; c.fillRect(dx, dy, w, h); };
      // Legs
      px(-5 + stride, 4, 4, 7, "#17231b"); px(1 - stride, 4, 4, 7, "#17231b");
      px(-5 + stride, 3, 4, 4, team.pants); px(1 - stride, 3, 4, 4, team.pants);
      // Body
      px(-8, -7, 16, 12, "#17231b"); px(-7, -6, 14, 10, team.jersey);
      // Helmet, with the facemask pointing toward the opponent
      let face = p.team === "off" ? 1 : -1;
      const partner = g.pocketActive() ? (p.team === "def" ? p.engaged : (p.mark?.engaged === p ? p.mark : null)) : null;
      if (partner) {
        face = partner.x >= p.x ? 1 : -1;
        // Arms reaching into the block.
        const ax = partner.x - p.x, ay = partner.y - p.y, al = Math.hypot(ax, ay) || 1;
        c.strokeStyle = "#e8c39e"; c.lineWidth = 3;
        c.beginPath(); c.moveTo(0, -2); c.lineTo(ax / al * 11, -2 + ay / al * 8); c.stroke();
      }
      px(-5, -15, 10, 9, "#17231b"); px(-4, -14, 8, 7, team.helmet);
      px(face > 0 ? 3 : -6, -11, 3, 3, "#e8e8e8");
      c.fillStyle = team.trim; c.font = "bold 8px monospace"; c.textAlign = "center";
      c.fillText(String(p.num), 0, 2);
      c.restore();
      c.textAlign = "left";
    }

    drawBall() {
      const c = this.ctx, b = this.game.ball;
      const x = Math.round(this.sx(b.x)), ground = Math.round(this.sy(b.y));
      const lift = b.state === "snap" ? -7 : b.z * 11;
      const air = b.state === "air";
      if (air) { c.fillStyle = "rgba(0,0,0,.35)"; c.beginPath(); c.ellipse(x, ground + 6, 6, 3, 0, 0, Math.PI * 2); c.fill(); }
      const y = ground - Math.round(lift);
      const s = air ? 1 + Math.min(0.7, b.z / 10) : 1;
      c.fillStyle = "#1b120c"; c.fillRect(x - 6 * s, y - 4 * s, 12 * s, 8 * s);
      c.fillStyle = "#9a5a2e"; c.fillRect(x - 4 * s, y - 3 * s, 8 * s, 6 * s);
      c.fillStyle = "#fff"; c.fillRect(x - 2 * s, y - 1, 4 * s, 2);
    }

    drawTarget(x, y) {
      const c = this.ctx;
      c.strokeStyle = "#fff"; c.lineWidth = 2;
      c.beginPath(); c.ellipse(this.sx(x), this.sy(y) + 6, 11, 6, 0, 0, Math.PI * 2); c.stroke();
    }

    drawAim() {
      const c = this.ctx, g = this.game, q = g.qb;
      const a = g.previewThrow(g.aim.x, g.aim.y);
      if (a.length < 2) return;
      const peak = Math.max(0.5, Math.min(7, 0.3 + a.length * 0.13));
      c.fillStyle = "rgba(255,255,255,.9)";
      for (let u = 0.05; u < 1; u += 0.05) {
        const z = 2 * (1 - u) + u + 4 * peak * u * (1 - u);
        const x = q.x + (a.x - q.x) * u, y = q.y + (a.y - q.y) * u;
        c.fillRect(this.sx(x) - 2, this.sy(y) - z * 11 - 2, 4, 4);
      }
      this.drawTarget(a.x, a.y);
      // Scrambling: show the circle the ball could land in.
      const scatter = g.throwScatter(a.length);
      if (scatter > 0) {
        c.strokeStyle = "rgba(255,200,90,.9)"; c.lineWidth = 2;
        c.beginPath();
        c.ellipse(this.sx(a.x), this.sy(a.y), scatter * Math.abs(this.sx(1) - this.sx(0)), scatter * Math.abs(this.sy(1) - this.sy(0)), 0, 0, Math.PI * 2);
        c.stroke();
      }
      // Where the mouse is (differs from the target only beyond maximum range).
      c.fillStyle = "#fff";
      const mx = this.sx(g.aim.x), my = this.sy(g.aim.y);
      c.fillRect(mx - 6, my - 1, 12, 2); c.fillRect(mx - 1, my - 6, 2, 12);
    }

    panel(x, y, w, h) {
      const c = this.ctx;
      c.fillStyle = "rgba(5,12,8,.84)"; c.fillRect(x, y, w, h);
      c.strokeStyle = "#b8ed75"; c.lineWidth = 2; c.strokeRect(x, y, w, h);
    }

    text(str, x, y, size = 13, color = "#f3f5e9") {
      const c = this.ctx;
      c.font = `bold ${size}px monospace`; c.fillStyle = color; c.textAlign = "center";
      c.fillText(str, x, y); c.textAlign = "left";
    }

    // Short label shown beside each play: what kind of play it is.
    playTag(p) {
      if (p.type === "pass") return p.screen ? "SCREEN" : p.pa ? "PLAY ACTION" : "PASS";
      return p.keep || p.read ? "QB RUN" : p.rpo ? "RPO" : p.jet ? "JET" : "RUN";
    }

    drawOverlay() {
      const g = this.game, mid = W / 2, green = "#b8ed75";
      if (g.state === "ready") {
        if (g.menu.open) this.drawPlaycall();
        else {
          const form = g.formation;
          const label = g.conversion ? "TWO-POINT TRY" : `${g.getDownText()}  •  ${g.getYardText()}`;
          this.panel(mid - 200, 6, 400, 50);
          this.text(`${g.play.name} (${this.playTag(g.play)})${g.flip ? "  FLIPPED" : ""}`, mid, 28, 17, green);
          this.text(`${form.name}  •  ${label}`, mid, 46, 12);
        }
      } else if (g.state === "over") {
        this.panel(mid - 200, 60, 400, 76);
        this.text(g.result.title, mid, 92, 24, green);
        this.text(g.result.detail, mid, 118, 13);
      } else if (g.state === "pat") {
        this.panel(mid - 200, 190, 400, 110);
        this.text("TOUCHDOWN!", mid, 225, 24, green);
        this.text("K: kick the extra point (+1)", mid, 258);
        this.text("E: go for two (+2)", mid, 280);
      } else if (g.state === "kick") this.drawKick();
      else if (g.state === "drive") {
        const d = g.drive, plays = d.plays || [];
        const top = 70, h = 190 + plays.length * 17;
        this.panel(mid - 260, top, 520, h);
        if (d.intro) this.text(d.intro, mid, top + 24, 13, "#ffd83d");
        this.text(`AWAY POSSESSION  •  ${d.team || ""}`, mid, top + 48, 13);
        this.text(d.title + (d.points ? `  +${d.points}` : ""), mid, top + 82, 26, d.points ? "#ff8a7d" : green);
        this.text(`Started at their ${d.start}  •  ${d.used}s off the clock`, mid, top + 106, 12);
        plays.forEach((line, i) => this.text(line, mid, top + 130 + i * 17, 11));
        if (d.plan) this.text(d.plan, mid, top + 134 + plays.length * 17, 12, "#ffd83d");
        this.text(`HOME ${g.score}  —  ${g.awayScore} AWAY`, mid, top + 156 + plays.length * 17, 15);
        this.text("Press E to take the field", mid, top + 178 + plays.length * 17, 13, green);
      } else if (g.state === "final") {
        const s = g.stats;
        this.panel(mid - 230, 150, 460, 220);
        this.text("FINAL", mid, 185, 16);
        this.text(g.message.toUpperCase(), mid, 222, 28, green);
        this.text(`HOME ${g.score}  —  ${g.awayScore} AWAY`, mid, 258, 18);
        this.text(`Passing: ${s.completions}/${s.attempts}, ${s.passYards} yds`, mid, 292, 13);
        this.text(`Rushing: ${s.rushYards} yds`, mid, 314, 13);
        this.text("Press E for a new game", mid, 345, 13, green);
      }
    }

    // The playcall screen: pick an offense (left/right), then a play (up/down), with the
    // play drawn as route art on the right. Same flow as ESPN NFL 2K5's playbook.
    drawPlaycall() {
      const c = this.ctx, g = this.game, core = window.FootballCore;
      const offs = core.OFFENSES, m = g.menu, off = offs[m.f];
      const green = "#b8ed75", dim = "#9fb58a";
      c.fillStyle = "rgba(4,10,6,.95)"; c.fillRect(16, 10, W - 32, H - 20);
      c.strokeStyle = green; c.lineWidth = 2; c.strokeRect(16, 10, W - 32, H - 20);

      // Header: situation on the left, score and clock on the right.
      c.textAlign = "left"; c.font = "bold 20px monospace"; c.fillStyle = green;
      c.fillText("PLAYCALL", 36, 44);
      c.font = "bold 14px monospace"; c.fillStyle = "#f3f5e9";
      const sit = g.conversion ? "TWO-POINT TRY" : `${g.getDownText()}  •  ${g.getYardText()}`;
      c.fillText(sit, 160, 44);
      c.textAlign = "right"; c.fillStyle = dim;
      c.fillText(`HOME ${g.score} - ${g.awayScore} AWAY   Q${g.quarter} ${Math.floor(g.clock / 60)}:${String(g.clock % 60).padStart(2, "0")}`, W - 36, 44);
      c.textAlign = "left";

      // Offense tabs.
      const tx = 36, tw = (W - 72) / offs.length;
      offs.forEach((f, i) => {
        const on = i === m.f, x = tx + i * tw;
        c.fillStyle = on ? green : "rgba(255,255,255,.07)"; c.fillRect(x + 2, 62, tw - 4, 30);
        this.text(f.short, x + tw / 2, 82, 13, on ? "#0b1a10" : "#f3f5e9");
      });
      this.text(`◄  ${off.note}  ►`, W / 2, 112, 11, dim);

      // Play list.
      const rowH = 28, y0 = 124, lx = 36, lw = 380;
      off.plays.forEach((name, i) => {
        const p = core.playNamed(name), y = y0 + i * rowH, on = i === m.i;
        c.fillStyle = on ? "rgba(184,237,117,.92)" : "rgba(255,255,255,.06)"; c.fillRect(lx, y, lw, rowH - 3);
        c.textAlign = "left"; c.font = "bold 13px monospace"; c.fillStyle = on ? "#0b1a10" : "#f3f5e9";
        c.fillText(`${(core.QUICK[i] || "").toUpperCase().padEnd(2)}${p.name}`, lx + 8, y + 18);
        c.textAlign = "right"; c.font = "bold 10px monospace";
        c.fillStyle = on ? "#0b1a10" : p.type === "run" ? "#ffd83d" : "#8fc7ff";
        c.fillText(this.playTag(p), lx + lw - 8, y + 18);
        c.font = "9px monospace"; c.fillStyle = on ? "rgba(11,26,16,.75)" : dim;
        c.fillText(p.form, lx + lw - 92, y + 18);
        c.textAlign = "left";
      });

      // Play art.
      const play = core.playNamed(off.plays[m.i]), form = core.FORMATIONS[play.form];
      const ax = 432, aw = W - 36 - ax;
      this.drawPlayArt(form, play, ax, 124, aw, 318);
      this.text(`${play.name}${g.flip ? " (FLIPPED)" : ""}  •  ${form.name}`, ax + aw / 2, 462, 14, green);
      this.text(play.desc || form.note, ax + aw / 2, 480, 10, dim);

      c.fillStyle = "rgba(255,255,255,.08)"; c.fillRect(36, H - 40, W - 72, 24);
      this.text("←/→ OFFENSE    ↑/↓ PLAY    1-0 - = QUICK PICK    F FLIP    E SELECT", W / 2, H - 23, 12, "#f3f5e9");
    }

    // One play drawn like a playbook diagram: downfield is up, routes are arrows.
    drawPlayArt(form, play, bx, by, bw, bh) {
      const c = this.ctx, g = this.game, core = window.FootballCore;
      const LOS = 50, top = 27, bottom = -10, S = Math.min(bw / FIELD_W, bh / (top - bottom));
      const ox = bx + (bw - FIELD_W * S) / 2, oy = by;
      const px = y => ox + y * S, py = x => oy + (top - (x - LOS)) * S;
      c.save();
      c.beginPath(); c.rect(ox, oy, FIELD_W * S, (top - bottom) * S); c.clip();
      c.fillStyle = "#2c7342"; c.fillRect(ox, oy, FIELD_W * S, (top - bottom) * S);
      c.fillStyle = "rgba(240,247,228,.35)";
      for (let d = bottom; d <= top; d += 5) if (d) c.fillRect(ox, py(LOS + d) - 0.5, FIELD_W * S, 1);
      for (let d = bottom; d <= top; d++) { c.fillRect(px(FIELD_W / 2 - 3), py(LOS + d), 3, 1); c.fillRect(px(FIELD_W / 2 + 3), py(LOS + d), 3, 1); }
      c.fillStyle = "#58a6ff"; c.fillRect(ox, py(LOS) - 1, FIELD_W * S, 2);

      const at = core.layout(form, LOS, g.flip);
      const colors = { X: "#6fe3ff", H: "#ffa94d", Y: "#ff8fd0", Z: "#c8ff6f", RB: "#ffe45c" };
      const arrow = (pts, color, width, sit) => {
        c.strokeStyle = color; c.fillStyle = color; c.lineWidth = width; c.lineJoin = "round";
        c.beginPath(); pts.forEach(([x, y], i) => i ? c.lineTo(px(y), py(x)) : c.moveTo(px(y), py(x))); c.stroke();
        const [x1, y1] = pts[pts.length - 2], [x2, y2] = pts[pts.length - 1];
        const ang = Math.atan2(py(x2) - py(x1), px(y2) - px(y1)), ex = px(y2), ey = py(x2);
        if (sit) { c.beginPath(); c.moveTo(ex + Math.sin(ang) * 6, ey - Math.cos(ang) * 6); c.lineTo(ex - Math.sin(ang) * 6, ey + Math.cos(ang) * 6); c.stroke(); return; }
        c.beginPath(); c.moveTo(ex, ey);
        c.lineTo(ex - Math.cos(ang - 0.45) * 9, ey - Math.sin(ang - 0.45) * 9);
        c.lineTo(ex - Math.cos(ang + 0.45) * 9, ey - Math.sin(ang + 0.45) * 9); c.closePath(); c.fill();
      };

      // Routes and blocks.
      for (const role of ["X", "H", "Y", "Z", "RB"]) {
        const name = play[role], from = at[role];
        if (name === "block") {
          c.strokeStyle = "#e8ecf2"; c.lineWidth = 3;
          c.beginPath(); c.moveTo(px(from.y) - 5, py(from.x + 2.2)); c.lineTo(px(from.y) + 5, py(from.x + 2.2)); c.stroke();
          continue;
        }
        if (play.type === "run" && role === "RB") continue;
        if (play.jet && role === "H") continue;
        let pts = core.buildRoute(name, from.x, from.y, LOS, form);
        pts = [[from.x, from.y], ...pts];
        const sit = !!core.ROUTES[name]?.sit;
        if (!sit && pts.length >= 2) {            // routes keep running their last direction
          const [ax, ay] = pts[pts.length - 2], [bx2, by2] = pts[pts.length - 1];
          const len = Math.hypot(bx2 - ax, by2 - ay) || 1;
          if (bx2 - LOS < 30) pts.push([bx2 + (bx2 - ax) / len * 3, Math.max(1, Math.min(FIELD_W - 1, by2 + (by2 - ay) / len * 3))]);
        }
        arrow(pts, colors[role], 2.5, sit);
      }
      if (play.type === "run") {
        const rb = at.RB, laneY = Math.max(3, Math.min(FIELD_W - 3, FIELD_W / 2 - (g.flip ? -1 : 1) * play.gap));
        const mx = LOS - (form.uc ? 2.9 : 4.6), my = FIELD_W / 2 - (form.uc ? 0.9 : 1.3);
        if (play.jet) {
          const h = at.H;
          arrow([[h.x, h.y], [LOS - Math.max(2.6, form.qb - 0.9), FIELD_W / 2 + 0.8], [LOS, laneY], [LOS + 9, laneY]], colors.H, 4, false);
        } else if (play.keep) {
          arrow([[LOS - form.qb, FIELD_W / 2], [LOS, laneY], [LOS + 9, laneY]], "#ffd83d", 4, false);
          arrow([[rb.x, rb.y], [mx, my], [LOS - 1, my - 3]], colors.RB, 2, false);   // the back fakes
        } else {
          arrow([[rb.x, rb.y], [mx, my], [LOS, laneY], [LOS + 9, laneY]], colors.RB, 4, false);
        }
        if (play.read) {                                 // keeper path on the read
          const keepY = Math.max(3, Math.min(FIELD_W - 3, FIELD_W - laneY));
          c.setLineDash([5, 4]);
          arrow([[LOS - form.qb, FIELD_W / 2], [LOS, keepY], [LOS + 8, keepY]], "#ffd83d", 2.5, false);
          c.setLineDash([]);
        }
      }
      if (play.pa) {                                     // the run fake
        const rb = at.RB, laneY = Math.max(3, Math.min(FIELD_W - 3, FIELD_W / 2 - 6));
        c.setLineDash([3, 4]);
        arrow([[rb.x, rb.y], [LOS - 2.5, FIELD_W / 2 - 2], [LOS + 0.5, laneY]], "rgba(255,228,92,.8)", 2, false);
        c.setLineDash([]);
      }
      if (play.boot) {
        c.setLineDash([5, 4]);
        arrow([[LOS - form.qb, FIELD_W / 2], [LOS - 4.5, FIELD_W / 2 + (g.flip ? -6.5 : 6.5)]], "#ffd83d", 2.5, false);
        c.setLineDash([]);
      }

      // Players.
      const dot = (x, y, fill, label) => {
        c.fillStyle = fill; c.beginPath(); c.arc(px(y), py(x), 6.5, 0, Math.PI * 2); c.fill();
        c.strokeStyle = "#0b120e"; c.lineWidth = 1.5; c.stroke();
        if (label) { c.font = "bold 9px monospace"; c.textAlign = "center"; c.fillStyle = "#0b120e"; c.fillText(label, px(y), py(x) + 3); c.textAlign = "left"; }
      };
      for (const dy of [-5.2, -2.6, 0, 2.6, 5.2]) dot(LOS - 0.7, FIELD_W / 2 + dy, "#f3f5e9");
      dot(LOS - form.qb, FIELD_W / 2, "#ffd83d", "Q");
      for (const role of ["X", "H", "Y", "Z", "RB"]) dot(at[role].x, at[role].y, colors[role], role === "RB" ? "R" : role === "H" && form.hPos === "RB" ? "F" : role);
      c.restore();
      c.strokeStyle = "#b8ed75"; c.lineWidth = 1; c.strokeRect(ox, oy, FIELD_W * S, (top - bottom) * S);
    }

    drawKick() {
      const c = this.ctx, k = this.game.kick, mid = W / 2;
      this.panel(mid - 230, 90, 460, 350);
      this.text(k.type === "pat" ? "EXTRA POINT" : `${k.distance}-YARD FIELD GOAL`, mid, 125, 20, "#b8ed75");
      // Uprights
      c.fillStyle = "#f4d45d";
      c.fillRect(mid - 75, 150, 6, 100); c.fillRect(mid + 69, 150, 6, 100);
      c.fillRect(mid - 75, 244, 150, 6); c.fillRect(mid - 3, 250, 6, 55);
      // Accuracy meter
      const barX = mid - 160, barW = 320, barY = 362;
      c.fillStyle = "#8d332e"; c.fillRect(barX, barY, barW, 22);
      c.fillStyle = "#4fa35c"; c.fillRect(mid - k.window * barW / 2, barY, k.window * barW, 22);
      c.fillStyle = "#fff"; c.fillRect(mid + k.needle * barW / 2 - 3, barY - 7, 6, 36);
      // Ball flight: where the needle stopped decides where the ball goes.
      const u = k.struck ? Math.min(1, k.flight / 0.8) : 0;
      const endX = mid + Math.max(-190, Math.min(190, k.needle / k.window * 62));
      const bx = mid + (endX - mid) * u, by = 330 - 135 * u, size = 16 - 8 * u;
      c.fillStyle = "#9a5a2e"; c.fillRect(bx - size / 2, by - size / 3, size, size * 0.66);
      if (k.struck && u >= 1) this.text(k.good ? "IT'S GOOD!" : "NO GOOD", mid, 420, 20, k.good ? "#b8ed75" : "#ff8a7d");
      else this.text(k.struck ? "..." : "Press E to kick", mid, 420, 13);
    }
  }
  window.GameRenderer = GameRenderer;
})();
