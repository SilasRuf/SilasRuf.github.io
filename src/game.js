// Game state and gameplay rules. Rendering is kept in render.js.
(() => {
  const W = 960, H = 540;
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const dist = (a,b) => Math.hypot(a.x-b.x, a.y-b.y);

  class FootballGame {
    constructor() {
      this.keys = new Set();
      this.mouse = {x:700,y:260};
      this.score = 0;
      this.quarter = 1;
      this.clock = 120;
      this.down = 1;
      this.toGo = 10;
      this.ballSpot = 25;
      this.message = "Ready for the snap.";
      this.playState = "ready";
      this.playTime = 0;
      this.lastClockTick = 0;
      this.resetPlay();
    }

    resetPlay() {
      this.qb = {x:250,y:270,r:12,speed:190};
      this.ball = {x:this.qb.x+10,y:this.qb.y,vx:0,vy:0,active:false,owner:"qb",target:null,life:0};
      this.receivers = [
        {x:420,y:155,route:"go",phase:0,baseY:155,r:10,number:1},
        {x:420,y:385,route:"out",phase:0,baseY:385,r:10,number:2},
        {x:365,y:270,route:"slant",phase:0,baseY:270,r:10,number:3}
      ];
      this.defenders = [
        {x:560,y:145,r:11,speed:100,cover:0},
        {x:590,y:270,r:11,speed:105,cover:1},
        {x:555,y:390,r:11,speed:100,cover:2},
        {x:690,y:230,r:11,speed:92,cover:1}
      ];
      this.playState = "ready";
      this.playTime = 0;
      this.message = "Move, aim, and click to pass.";
    }

    keyDown(key) { this.keys.add(key.toLowerCase()); }
    keyUp(key) { this.keys.delete(key.toLowerCase()); }
    setMouse(x,y) { this.mouse.x=x; this.mouse.y=y; }

    startPlay() {
      if (this.playState === "ready") {
        this.playState = "live";
        this.message = "Play is live!";
      }
    }

    throwBall(x,y) {
      if (this.playState === "ready") this.startPlay();
      if (this.playState !== "live" || this.ball.owner !== "qb") return;
      // Clicking near a receiver leads the throw toward that receiver.
      let target = null;
      for (const rec of this.receivers) if (Math.hypot(rec.x-x,rec.y-y)<34) target=rec;
      const tx = target ? target.x + 45 : x;
      const ty = target ? target.y : y;
      const dx=tx-this.qb.x, dy=ty-this.qb.y, len=Math.max(1,Math.hypot(dx,dy));
      this.ball = {x:this.qb.x+dx/len*17,y:this.qb.y+dy/len*17,vx:dx/len*470,vy:dy/len*470,active:true,owner:"air",target,life:0};
      this.message = "Pass in the air!";
    }

    update(dt) {
      if (this.playState !== "live") return;
      this.playTime += dt;
      if (this.playTime-this.lastClockTick>=1) {
        this.clock=Math.max(0,this.clock-1);
        this.lastClockTick=this.playTime;
      }
      if (this.ball.owner==="qb") {
        let dx=0,dy=0;
        if(this.keys.has("a")||this.keys.has("arrowleft")) dx--;
        if(this.keys.has("d")||this.keys.has("arrowright")) dx++;
        if(this.keys.has("w")||this.keys.has("arrowup")) dy--;
        if(this.keys.has("s")||this.keys.has("arrowdown")) dy++;
        const l=Math.hypot(dx,dy)||1;
        this.qb.x=clamp(this.qb.x+dx/l*this.qb.speed*dt,55,900);
        this.qb.y=clamp(this.qb.y+dy/l*this.qb.speed*dt,70,470);
        this.ball.x=this.qb.x+10; this.ball.y=this.qb.y;
        for(const rec of this.receivers) this.moveReceiver(rec,dt);
      }

      if(this.ball.owner==="air") {
        this.ball.x+=this.ball.vx*dt; this.ball.y+=this.ball.vy*dt; this.ball.life+=dt;
        // Catch if a receiver reaches the ball.
        for(const rec of this.receivers) {
          if(dist(this.ball,rec)<19) { this.ball.owner="receiver"; this.ball.carrier=rec; this.ball.active=false; this.message="COMPLETE! Keep running!"; break; }
        }
        // Interception if a defender reaches the ball.
        if(this.ball.owner==="air") for(const def of this.defenders) {
          if(dist(this.ball,def)<18) { this.ball.owner="dead"; this.message="INTERCEPTED!"; this.endPlay(false); break; }
        }
        if(this.ball.life>1.8 || this.ball.x<25 || this.ball.x>940 || this.ball.y<30 || this.ball.y>510) {
          if(this.ball.owner==="air") { this.ball.owner="dead"; this.message="Incomplete pass."; this.endPlay(false); }
        }
      }

      if(this.ball.owner==="receiver") {
        const carrier=this.ball.carrier;
        const nearest=this.defenders.reduce((a,b)=>dist(a,carrier)<dist(b,carrier)?a:b);
        const dx=nearest.x-carrier.x,dy=nearest.y-carrier.y,l=Math.hypot(dx,dy)||1;
        // Carrier advances toward the right end zone, avoiding the nearest defender.
        carrier.x=clamp(carrier.x+(115+dx/l*35)*dt,35,925);
        carrier.y=clamp(carrier.y+(-dy/l*38)*dt,65,475);
        this.ball.x=carrier.x; this.ball.y=carrier.y-5;
        if(carrier.x>900) { this.score+=7; this.message="TOUCHDOWN! +7"; this.endPlay(true); }
      }

      if(this.ball.owner==="receiver" || this.ball.owner==="qb") {
        const carrier=this.ball.owner==="qb"?this.qb:this.ball.carrier;
        for(const def of this.defenders) {
          const target=carrier;
          const dx=target.x-def.x,dy=target.y-def.y,l=Math.hypot(dx,dy)||1;
          def.x+=dx/l*def.speed*dt; def.y+=dy/l*def.speed*dt;
          if(dist(def,target)<18) {
            this.message="TACKLED! Play over.";
            this.endPlay(false);
            break;
          }
        }
      }
      if(this.clock<=0) { this.message="End of quarter."; this.quarter=Math.min(4,this.quarter+1); this.clock=120; this.resetPlay(); }
    }

    moveReceiver(rec,dt) {
      rec.phase+=dt;
      if(rec.route==="go") { rec.x=Math.min(790,rec.x+100*dt); rec.y=rec.baseY+Math.sin(rec.phase*3)*8; }
      if(rec.route==="out") { rec.x=Math.min(700,rec.x+90*dt); rec.y=rec.baseY+(rec.phase>1.1?-65:Math.sin(rec.phase*2)*5); }
      if(rec.route==="slant") { rec.x=Math.min(650,rec.x+95*dt); rec.y=rec.baseY-rec.phase*24; }
    }

    endPlay(success) {
      if(this.playState!=="live") return;
      this.playState="over";
      if(success) { this.down=1; this.toGo=10; this.ballSpot=25; }
      else {
        this.down++;
        if(this.down>4) { this.down=1; this.toGo=10; this.ballSpot=25; this.message+=" Turnover on downs."; }
        else this.toGo=Math.max(1,this.toGo-3);
      }
    }

    nextPlay() {
      if(this.playState==="over") {
        this.ballSpot=Math.min(99,this.ballSpot+Math.max(2,11-this.toGo));
        this.resetPlay();
      } else if(this.playState==="ready") {
        this.startPlay();
      } else {
        this.playState="over";
        this.message="Play stopped.";
      }
    }

    getDownText() {
      const ord=["1ST","2ND","3RD","4TH"][Math.min(3,this.down-1)];
      return `${ord} & ${this.toGo}`;
    }
  }
  window.FootballGame = FootballGame;
  window.GAME_WIDTH=W; window.GAME_HEIGHT=H;
})();
