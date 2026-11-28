// Browser input, animation loop, and HUD updates.
(() => {
  const canvas = document.getElementById("game");
  const game = new FootballGame();
  const renderer = new GameRenderer(canvas, game);
  const el = id => document.getElementById(id);
  const button = el("next");
  let mouse = null;                       // pointer position over the field, in canvas pixels
  let pressed = false;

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
    if (e.code === "KeyV" && !e.repeat) renderer.showPocket = !renderer.showPocket;
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key)) e.preventDefault();
    game.keyDown(keyName(e), e.repeat);
  });
  window.addEventListener("keyup", e => game.keyUp(keyName(e)));
  window.addEventListener("blur", () => { game.releaseKeys(); pressed = false; });

  // Passing: the mouse shows where the ball will go; click to throw it there.
  const throwTo = point => { const spot = renderer.toWorld(point.x, point.y); game.throwBall(spot.x, spot.y); };
  canvas.addEventListener("pointermove", e => { mouse = getPoint(e); });
  canvas.addEventListener("pointerleave", () => { mouse = null; });
  canvas.addEventListener("pointerdown", e => {
    if (e.button !== 0) return;
    mouse = getPoint(e);
    pressed = game.canThrow();
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointerup", e => {
    if (e.button !== 0 || !pressed) return;
    pressed = false;
    throwTo(getPoint(e));
    if (e.pointerType !== "mouse") mouse = null;
  });
  canvas.addEventListener("pointercancel", () => { pressed = false; mouse = null; });

  // The button only dismisses result screens. Snapping is always the E key.
  button.addEventListener("click", () => { game.keyDown("e"); game.keyUp("e"); button.blur(); });

  // Only touch the DOM when a value actually changes.
  const setText = (id, value) => { const node = el(id); if (node.textContent !== String(value)) node.textContent = value; };

  let previous = performance.now();
  function frame(now) {
    const dt = Math.max(0, Math.min(.033, (now - previous) / 1000)); previous = now;
    game.update(dt);
    // Re-read the aim every frame because the camera moves under a still mouse.
    if (mouse) { const spot = renderer.toWorld(mouse.x, mouse.y); game.setAim(spot.x, spot.y); }
    else game.clearAim();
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
