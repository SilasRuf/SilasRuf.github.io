// Canvas rendering only: this file does not decide gameplay outcomes.
(() => {
  class GameRenderer {
    constructor(canvas, game) { this.canvas=canvas; this.ctx=canvas.getContext("2d"); this.game=game; }
    draw() {
      const c=this.ctx,g=this.game;
      c.clearRect(0,0,960,540);
      c.fillStyle="#286b3d"; c.fillRect(0,0,960,540);
      // Alternating turf stripes.
      for(let x=0;x<960;x+=80){c.fillStyle=(x/80)%2?"#2d7543":"#286b3d";c.fillRect(x,0,80,540);}
      // End zones and field boundaries.
      c.fillStyle="#1e5036";c.fillRect(0,48,45,444);c.fillRect(915,48,45,444);
      c.strokeStyle="#e7f0d7";c.lineWidth=3;c.strokeRect(44,48,872,444);
      c.lineWidth=2;c.strokeStyle="rgba(238,246,220,.75)";
      for(let x=100;x<920;x+=80){c.beginPath();c.moveTo(x,49);c.lineTo(x,491);c.stroke();}
      // Hash marks.
      c.lineWidth=1;for(let x=70;x<920;x+=20){c.beginPath();c.moveTo(x,260);c.lineTo(x+7,260);c.stroke();}
      c.fillStyle="rgba(255,255,255,.65)";c.font="bold 15px monospace";
      for(let x=120;x<900;x+=160){const n=Math.round((x-40)/8);c.fillText(String(n),x,80);c.fillText(String(n),x,475);}
      // First-down marker and line of scrimmage.
      c.setLineDash([8,7]);c.strokeStyle="#f4d45d";c.lineWidth=2;c.beginPath();c.moveTo(360,49);c.lineTo(360,491);c.stroke();c.setLineDash([]);
      c.strokeStyle="#f5f5ef";c.lineWidth=2;c.beginPath();c.moveTo(250,49);c.lineTo(250,491);c.stroke();
      this.drawPlayer(g.qb,"#f5f0d4","QB");
      for(const r of g.receivers)this.drawPlayer(r,"#8bd8ff",String(r.number));
      for(const d of g.defenders)this.drawPlayer(d,"#f08b79","D");
      if(g.ball.owner==="air"||g.ball.owner==="qb"||g.ball.owner==="receiver") this.drawBall(g.ball.x,g.ball.y);
      if(g.ball.owner==="qb") this.drawAim();
      if(g.playState==="ready"||g.playState==="over") {
        c.fillStyle="rgba(5,12,8,.66)";c.fillRect(280,215,400,105);
        c.strokeStyle="#b8ed75";c.strokeRect(280,215,400,105);
        c.fillStyle="#f3f5e9";c.textAlign="center";c.font="bold 19px monospace";
        c.fillText(g.playState==="ready"?"READY FOR THE SNAP":"PLAY COMPLETE",480,255);
        c.font="13px monospace";c.fillStyle="#b8ed75";
        c.fillText(g.playState==="ready"?"Move the QB or click to start":"Press NEW PLAY to continue",480,284);
        c.textAlign="left";
      }
    }
    drawPlayer(p,color,label) {
      const c=this.ctx,x=Math.round(p.x),y=Math.round(p.y);
      c.fillStyle="rgba(0,0,0,.25)";c.fillRect(x-8,y+8,18,5);
      c.fillStyle="#17231b";c.fillRect(x-9,y-10,19,21);
      c.fillStyle=color;c.fillRect(x-8,y-11,16,18);
      c.fillStyle="#17231b";c.fillRect(x-5,y-16,10,7);
      c.fillStyle="#fff";c.font="bold 8px monospace";c.textAlign="center";c.fillText(label,x,y+2);c.textAlign="left";
    }
    drawBall(x,y) {
      const c=this.ctx;c.fillStyle="#1b120c";c.fillRect(Math.round(x)-5,Math.round(y)-3,10,6);
      c.fillStyle="#f0c18a";c.fillRect(Math.round(x)-3,Math.round(y)-1,6,2);
    }
    drawAim() {
      const c=this.ctx,g=this.game;c.strokeStyle="rgba(255,255,255,.65)";c.setLineDash([5,5]);c.beginPath();c.moveTo(g.qb.x,g.qb.y);c.lineTo(g.mouse.x,g.mouse.y);c.stroke();c.setLineDash([]);
      c.fillStyle="#fff";c.fillRect(g.mouse.x-3,g.mouse.y-3,6,6);
    }
  }
  window.GameRenderer=GameRenderer;
})();
