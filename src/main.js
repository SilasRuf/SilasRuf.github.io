// Browser input, animation loop, and HUD updates.
(() => {
  const canvas=document.getElementById("game");
  const game=new FootballGame();
  const renderer=new GameRenderer(canvas,game);
  const scoreEl=document.getElementById("score"), downEl=document.getElementById("down");
  const yardEl=document.getElementById("yard"), statusEl=document.getElementById("status");
  const clockEl=document.getElementById("clock"), quarterEl=document.getElementById("quarter");
  const progressEl=document.getElementById("progress");
  const getPoint=(event)=>{
    const rect=canvas.getBoundingClientRect();
    return {x:(event.clientX-rect.left)*canvas.width/rect.width,y:(event.clientY-rect.top)*canvas.height/rect.height};
  };
  window.addEventListener("keydown",e=>{game.keyDown(e.key);if(["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"," "].includes(e.key))e.preventDefault();});
  window.addEventListener("keyup",e=>game.keyUp(e.key));
  canvas.addEventListener("mousemove",e=>{const p=getPoint(e);game.setMouse(p.x,p.y);});
  canvas.addEventListener("click",e=>{const p=getPoint(e);game.throwBall(p.x,p.y);});
  document.getElementById("snap").addEventListener("click",()=>game.nextPlay());
  let previous=performance.now();
  function frame(now){
    const dt=Math.min(.033,(now-previous)/1000);previous=now;
    game.update(dt);renderer.draw();
    scoreEl.textContent=game.score;
    downEl.textContent=game.getDownText();
    yardEl.textContent=`OWN ${game.ballSpot}`;
    statusEl.textContent=game.message;
    clockEl.textContent=`${Math.floor(game.clock/60)}:${String(game.clock%60).padStart(2,"0")}`;
    quarterEl.textContent=`Q${game.quarter}`;
    progressEl.style.width=`${Math.min(100,game.ballSpot)}%`;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
