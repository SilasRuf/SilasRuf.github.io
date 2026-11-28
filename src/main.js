// Browser input, animation loop, and HUD updates.
(() => {
  const canvas = document.getElementById("game");
  const game = new FootballGame();
  const renderer = new GameRenderer(canvas, game);
  const el = id => document.getElementById(id);
  const button = el("next");
  const DRAG_THRESHOLD = 12;              // pixels; anything shorter is a click
  let press = null;

  const getPoint = event => {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * canvas.width / rect.width,
      y: (event.clientY - rect.top) * canvas.height / rect.height
    };
  };

  // Use physical key positions so Shift doesn't change what W/S report.
  const keyName = e => {
    if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3);
    if (e.code === "Space") return " ";
    if (e.code.startsWith("Shift")) return "shift";
    return e.key;
  };

  window.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Escape") { press = null; game.cancelAim(); return; }
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key)) e.preventDefault();
    game.keyDown(keyName(e), e.repeat);
  });
  window.addEventListener("keyup", e => game.keyUp(keyName(e)));
  window.addEventListener("blur", () => { game.releaseKeys(); game.cancelAim(); press = null; });

  // Passing: press anywhere, pull back, release. A quick click throws to that spot.
  canvas.addEventListener("pointerdown", e => {
    if (e.button === 2) { press = null; game.cancelAim(); return; }
    if (e.button !== 0 || !game.canThrow()) return;
    press = { ...getPoint(e), dragged: false };
    canvas.setPointerCapture(e.pointerId);
    game.startAim();
  });
  canvas.addEventListener("pointermove", e => {
    if (!press) return;
    const p = getPoint(e);
    const dx = press.x - p.x, dy = press.y - p.y;
    if (Math.hypot(dx, dy) > DRAG_THRESHOLD) press.dragged = true;
    if (press.dragged) {
      const offset = renderer.dragToYards(dx, dy);
      game.dragAim(offset.x, offset.y);
    }
  });
  canvas.addEventListener("pointerup", e => {
    if (!press || e.button !== 0) return;
    const p = getPoint(e);
    if (!press.dragged) {
      const spot = renderer.toWorld(p.x, p.y);
      game.clickThrow(spot.x, spot.y);
    } else if (Math.hypot(press.x - p.x, press.y - p.y) > DRAG_THRESHOLD) {
      game.releaseAim();
    } else game.cancelAim();             // dragged back to the start: cancel
    press = null;
  });
  canvas.addEventListener("pointercancel", () => { press = null; game.cancelAim(); });
  canvas.addEventListener("contextmenu", e => { e.preventDefault(); press = null; game.cancelAim(); });

  // The button only dismisses result screens. Snapping is always the E key.
  button.addEventListener("click", () => { game.keyDown("e"); game.keyUp("e"); button.blur(); });

  // Only touch the DOM when a value actually changes.
  const setText = (id, value) => { const node = el(id); if (node.textContent !== String(value)) node.textContent = value; };

  let previous = performance.now();
  function frame(now) {
    const dt = Math.max(0, Math.min(.033, (now - previous) / 1000)); previous = now;
    game.update(dt);
    renderer.draw(dt);
    setText("score", game.score);
    setText("away-score", game.awayScore);
    setText("down", game.getDownText());
    setText("yard", game.getYardText());
    setText("status", game.message);
    setText("hint", game.getHint());
    setText("clock", `${Math.floor(game.clock / 60)}:${String(game.clock % 60).padStart(2, "0")}`);
    setText("quarter", `Q${game.quarter}`);
    el("progress").style.width = `${Math.min(100, game.ballOn)}%`;
    button.disabled = !["over", "drive", "final"].includes(game.state);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
