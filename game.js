(() => {
  "use strict";

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const W = 960;
  const H = 540;
  const GROUND_Y = 442;
  const GRAVITY = 2150;
  const JUMP_VEL = -760;
  const DOUBLE_JUMP_VEL = -680;
  const BASE_SPEED = 370;
  const MAX_SPEED = 760;
  const BOOST_BONUS = 210;
  const RACE_LENGTH = 500; // meters to finish line
  const PX_PER_METER = 14;
  const BEST_KEY = "skate_sprint_g0208_best";

  // UI elements
  const scoreVal = document.getElementById("scoreVal");
  const distVal = document.getElementById("distVal");
  const comboCard = document.getElementById("comboCard");
  const comboVal = document.getElementById("comboVal");
  const boostFill = document.getElementById("boostFill");
  const bestVal = document.getElementById("bestVal");

  const titleOverlay = document.getElementById("titleOverlay");
  const pauseOverlay = document.getElementById("pauseOverlay");
  const gameOverOverlay = document.getElementById("gameOverOverlay");

  const finalScore = document.getElementById("finalScore");
  const finalDist = document.getElementById("finalDist");
  const finalSpeed = document.getElementById("finalSpeed");
  const finalBest = document.getElementById("finalBest");

  const startBtn = document.getElementById("startBtn");
  const resumeBtn = document.getElementById("resumeBtn");
  const restartFromPauseBtn = document.getElementById("restartFromPauseBtn");
  const retryBtn = document.getElementById("retryBtn");
  const pauseBtn = document.getElementById("pauseBtn");
  const muteBtn = document.getElementById("muteBtn");
  const barStartBtn = document.getElementById("barStartBtn");
  const barRestartBtn = document.getElementById("barRestartBtn");

  const touchControls = document.getElementById("touchControls");
  const touchDuck = document.getElementById("touchDuck");
  const touchBoost = document.getElementById("touchBoost");
  const touchJump = document.getElementById("touchJump");

  // Audio synthesizer (Web Audio API)
  let audioCtx = null;
  let muted = false;

  function ensureAudio() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const AC = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
  }

  function playTone(freq, endFreq, duration, type = "sine", vol = 0.09) {
    if (muted || !audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  const sfx = {
    jump: (dbl) => playTone(dbl ? 320 : 210, dbl ? 620 : 460, 0.13, "triangle", 0.1),
    coin: () => {
      playTone(880, 1320, 0.08, "sine", 0.075);
      setTimeout(() => playTone(1320, 1760, 0.09, "sine", 0.06), 45);
    },
    drink: () => playTone(440, 1080, 0.2, "triangle", 0.09),
    grind: () => playTone(190 + Math.random() * 60, 120, 0.05, "sawtooth", 0.025),
    crash: () => {
      playTone(170, 42, 0.34, "sawtooth", 0.16);
      playTone(90, 35, 0.28, "square", 0.1);
    },
  };

  // State
  let state = "title"; // title | playing | paused | gameover
  let bestScore = Number(localStorage.getItem(BEST_KEY) || 0);
  bestVal.textContent = bestScore;

  const keys = {
    duck: false,
    boost: false,
  };

  let world = {};
  let player = {};
  let obstacles = [];
  let rails = [];
  let collectibles = [];
  let particles = [];
  let popups = [];
  let skylineFar = [];
  let skylineNear = [];
  let palms = [];
  let lastTime = 0;

  function buildParallax() {
    skylineFar = [];
    for (let x = 0; x < W + 220; ) {
      const bw = 48 + Math.random() * 72;
      const bh = 95 + Math.random() * 140;
      skylineFar.push({ x, w: bw, h: bh });
      x += bw + 6 + Math.random() * 16;
    }

    skylineNear = [];
    for (let x = 0; x < W + 260; ) {
      const bw = 64 + Math.random() * 96;
      const bh = 55 + Math.random() * 115;
      const windows = [];
      const cols = Math.floor((bw - 16) / 14);
      const rows = Math.floor((bh - 20) / 18);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (Math.random() > 0.38) {
            windows.push({ rx: 10 + c * 14, ry: 12 + r * 18 });
          }
        }
      }
      skylineNear.push({ x, w: bw, h: bh, windows });
      x += bw + 10 + Math.random() * 24;
    }

    palms = [];
    for (let x = 60; x < W + 300; x += 220 + Math.random() * 120) {
      palms.push({ x, h: 115 + Math.random() * 45, lean: (Math.random() - 0.5) * 18 });
    }
  }

  function resetRun() {
    world = {
      speed: BASE_SPEED,
      distance: 0,
      score: 0,
      combo: 1,
      comboTimer: 0,
      topSpeedKmh: 28,
      spawnTimer: 1.05,
      coinTimer: 0.7,
      roadOffset: 0,
      shake: 0,
      elapsed: 0,
    };

    player = {
      x: 175,
      y: GROUND_Y,
      vy: 0,
      w: 44,
      h: 64,
      duckH: 36,
      grounded: true,
      grinding: false,
      ducking: false,
      jumpsLeft: 2,
      coyoteTimer: 0,
      boost: 100,
      boosting: false,
      wheelAngle: 0,
      tilt: 0,
      invuln: 0,
      grindSfxTimer: 0,
    };

    obstacles = [];
    rails = [];
    collectibles = [];
    particles = [];
    popups = [];
    updateHUD();
  }

  function startGame() {
    ensureAudio();
    resetRun();
    state = "playing";
    titleOverlay.hidden = true;
    pauseOverlay.hidden = true;
    gameOverOverlay.hidden = true;
    if (window.matchMedia("(pointer: coarse)").matches) {
      touchControls.hidden = false;
    }
  }

  function togglePause() {
    if (state === "playing") {
      state = "paused";
      pauseOverlay.hidden = false;
    } else if (state === "paused") {
      state = "playing";
      pauseOverlay.hidden = true;
      lastTime = performance.now();
    }
  }

  function triggerFinish() {
    state = "gameover";
    sfx.drink();
    spawnBurst(player.x, player.y - 40, "#ffd166", 28, 300);
    spawnBurst(player.x, player.y - 40, "#38bdf8", 22, 260);
    spawnBurst(player.x, player.y - 40, "#ff6b4a", 18, 240);

    const roundedScore = Math.floor(world.score + 500);
    world.score = roundedScore;
    if (roundedScore > bestScore) {
      bestScore = roundedScore;
      localStorage.setItem(BEST_KEY, String(bestScore));
    }

    const badgeEl = gameOverOverlay.querySelector(".badge");
    const headingEl = gameOverOverlay.querySelector("h2");
    if (badgeEl) {
      badgeEl.textContent = "FINISH!";
      badgeEl.classList.remove("danger");
    }
    if (headingEl) headingEl.textContent = "RACE COMPLETE!";

    finalScore.textContent = roundedScore;
    finalDist.textContent = `${RACE_LENGTH}m`;
    finalSpeed.textContent = Math.round(world.topSpeedKmh) + " km/h";
    finalBest.textContent = bestScore;
    bestVal.textContent = bestScore;
    updateHUD();

    gameOverOverlay.hidden = false;
    touchControls.hidden = true;
  }

  function triggerGameOver() {
    state = "gameover";
    world.shake = 14;
    sfx.crash();
    spawnBurst(player.x, player.y - 26, "#ff6b4a", 24, 280);
    spawnBurst(player.x, player.y - 26, "#ffd166", 14, 220);

    const roundedScore = Math.floor(world.score);
    if (roundedScore > bestScore) {
      bestScore = roundedScore;
      localStorage.setItem(BEST_KEY, String(bestScore));
    }

    const badgeEl = gameOverOverlay.querySelector(".badge");
    const headingEl = gameOverOverlay.querySelector("h2");
    if (badgeEl) {
      badgeEl.textContent = "WIPEOUT!";
      badgeEl.classList.add("danger");
    }
    if (headingEl) headingEl.textContent = "RUN COMPLETE";

    finalScore.textContent = roundedScore;
    finalDist.textContent = Math.floor(world.distance) + "m";
    finalSpeed.textContent = Math.round(world.topSpeedKmh) + " km/h";
    finalBest.textContent = bestScore;
    bestVal.textContent = bestScore;

    gameOverOverlay.hidden = false;
    touchControls.hidden = true;
  }

  function doJump() {
    if (state === "title") {
      startGame();
      return;
    }
    if (state === "gameover") {
      startGame();
      return;
    }
    if (state !== "playing") return;

    ensureAudio();
    if (player.grounded || player.grinding || player.coyoteTimer > 0) {
      player.vy = JUMP_VEL;
      player.grounded = false;
      player.grinding = false;
      player.coyoteTimer = 0;
      player.jumpsLeft = 1;
      player.tilt = -0.28;
      sfx.jump(false);
      spawnBurst(player.x - 10, player.y, "#f1f5f9", 7, 110);
    } else if (player.jumpsLeft > 0) {
      player.vy = DOUBLE_JUMP_VEL;
      player.jumpsLeft = 0;
      player.tilt = -0.45;
      sfx.jump(true);
      spawnBurst(player.x, player.y - 8, "#2de2e6", 10, 140);
      addPopup(player.x, player.y - 72, "FLIP!", "#2de2e6");
      world.score += 25 * world.combo;
    }
  }

  function spawnBurst(x, y, color, count, speed) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 40 + Math.random() * speed;
      particles.push({
        x,
        y,
        vx: Math.cos(a) * sp - world.speed * 0.25,
        vy: Math.sin(a) * sp - 40,
        life: 0.3 + Math.random() * 0.35,
        maxLife: 0.65,
        size: 2.5 + Math.random() * 3.5,
        color,
      });
    }
  }

  function addPopup(x, y, text, color = "#ffd166") {
    popups.push({ x, y, text, color, life: 0.75 });
  }

  function spawnHazard() {
    const roll = Math.random();
    const x = W + 60;

    if (roll < 0.24) {
      // Grind rail + coins above
      const rw = 190 + Math.random() * 140;
      const ry = GROUND_Y - 68;
      rails.push({ x, y: ry, w: rw, h: 10 });
      const count = Math.floor(rw / 48);
      for (let i = 0; i < count; i++) {
        collectibles.push({
          x: x + 28 + i * 48,
          y: ry - 32,
          r: 11,
          kind: "coin",
          phase: i * 0.6,
        });
      }
      world.spawnTimer = Math.max(0.75, 1.3 - world.elapsed * 0.004);
      return;
    }

    if (roll < 0.5) {
      // Cone (low jump)
      obstacles.push({
        kind: "cone",
        x,
        y: GROUND_Y - 40,
        w: 30,
        h: 40,
      });
    } else if (roll < 0.76) {
      // Traffic barrier (medium jump)
      obstacles.push({
        kind: "barrier",
        x,
        y: GROUND_Y - 52,
        w: 44,
        h: 52,
      });
    } else {
      // Overhead sign (duck under)
      obstacles.push({
        kind: "overhead",
        x,
        y: GROUND_Y - 96,
        w: 84,
        h: 48,
      });
    }

    const baseGap = Math.max(0.72, 1.42 - world.elapsed * 0.006);
    world.spawnTimer = baseGap + Math.random() * 0.48;
  }

  function spawnCollectible() {
    const x = W + 40;
    const isDrink = Math.random() < 0.16;
    if (isDrink) {
      collectibles.push({
        x,
        y: GROUND_Y - 34 - Math.random() * 64,
        r: 13,
        kind: "drink",
        phase: Math.random() * Math.PI * 2,
      });
    } else {
      const arc = Math.random() < 0.45;
      const count = arc ? 4 : 3;
      const baseY = GROUND_Y - 38;
      for (let i = 0; i < count; i++) {
        const yOff = arc ? Math.sin((i / (count - 1)) * Math.PI) * 58 : 0;
        collectibles.push({
          x: x + i * 38,
          y: baseY - yOff,
          r: 11,
          kind: "coin",
          phase: i * 0.5,
        });
      }
    }
    world.coinTimer = 1.6 + Math.random() * 1.4;
  }

  function bumpCombo(amount = 0.25) {
    world.combo = Math.min(8, Math.round((world.combo + amount) * 10) / 10);
    world.comboTimer = 2.8;
  }

  function rectOverlap(a, b) {
    return (
      a.x < b.x + b.w &&
      a.x + a.w > b.x &&
      a.y < b.y + b.h &&
      a.y + a.h > b.y
    );
  }

  function updateHUD() {
    scoreVal.textContent = Math.floor(world.score);
    distVal.textContent = Math.floor(world.distance) + "m";
    boostFill.style.width = `${Math.max(0, Math.min(100, player.boost))}%`;
    if (world.combo > 1) {
      comboCard.hidden = false;
      comboVal.textContent = `x${world.combo.toFixed(1).replace(/\.0$/, "")}`;
    } else {
      comboCard.hidden = true;
    }
  }

  function update(dt) {
    // Parallax scrolls subtly even on title screen
    const scrollSpeed = state === "playing" ? world.speed : 95;
    if (state === "paused") return;

    world.roadOffset = (world.roadOffset + scrollSpeed * dt) % 80;
    for (const b of skylineFar) {
      b.x -= scrollSpeed * 0.14 * dt;
      if (b.x + b.w < 0) b.x = W + 60 + Math.random() * 60;
    }
    for (const b of skylineNear) {
      b.x -= scrollSpeed * 0.3 * dt;
      if (b.x + b.w < 0) b.x = W + 40 + Math.random() * 80;
    }
    for (const p of palms) {
      p.x -= scrollSpeed * 0.58 * dt;
      if (p.x < -80) p.x = W + 120 + Math.random() * 160;
    }

    if (world.shake > 0) world.shake = Math.max(0, world.shake - 38 * dt);

    // Update particles even on gameover
    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 520 * dt;
      pt.life -= dt;
      if (pt.life <= 0) particles.splice(i, 1);
    }

    for (let i = popups.length - 1; i >= 0; i--) {
      const pop = popups[i];
      pop.y -= 48 * dt;
      pop.life -= dt;
      if (pop.life <= 0) popups.splice(i, 1);
    }

    if (state !== "playing") {
      player.wheelAngle += scrollSpeed * 0.04 * dt;
      return;
    }

    world.elapsed += dt;

    // Speed & Boost
    const targetSpeed = Math.min(MAX_SPEED, BASE_SPEED + world.elapsed * 9.5);
    player.boosting = keys.boost && player.boost > 2;
    if (player.boosting) {
      player.boost = Math.max(0, player.boost - 34 * dt);
      world.speed += (targetSpeed + BOOST_BONUS - world.speed) * Math.min(1, dt * 8);
      if (Math.random() < 0.65) {
        particles.push({
          x: player.x - 24,
          y: player.y - 10 - Math.random() * 34,
          vx: -world.speed * 0.85,
          vy: (Math.random() - 0.5) * 20,
          life: 0.22,
          maxLife: 0.22,
          size: 3,
          color: "#2de2e6",
        });
      }
    } else {
      player.boost = Math.min(100, player.boost + 9 * dt);
      world.speed += (targetSpeed - world.speed) * Math.min(1, dt * 4);
    }

    const kmh = world.speed * 0.078;
    if (kmh > world.topSpeedKmh) world.topSpeedKmh = kmh;

    world.distance += (world.speed * dt) / PX_PER_METER;
    world.score += (world.speed * dt * 0.045) * world.combo;

    if (world.distance >= RACE_LENGTH) {
      world.distance = RACE_LENGTH;
      triggerFinish();
      return;
    }

    if (world.comboTimer > 0) {
      world.comboTimer -= dt;
      if (world.comboTimer <= 0) world.combo = 1;
    }

    // Player physics
    player.ducking = keys.duck && (player.grounded || player.grinding);
    const prevY = player.y;
    if (!player.grounded && !player.grinding) {
      const grav = keys.duck ? GRAVITY * 1.9 : GRAVITY;
      player.vy += grav * dt;
      player.y += player.vy * dt;
      player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
    } else {
      player.coyoteTimer = 0.09;
    }

    player.wheelAngle += world.speed * 0.045 * dt;
    player.tilt += (0 - player.tilt) * Math.min(1, dt * 10);

    // Rail landing & grinding
    let onRail = false;
    for (let i = rails.length - 1; i >= 0; i--) {
      const r = rails[i];
      r.x -= world.speed * dt;
      if (
        player.vy >= 0 &&
        player.x + 12 > r.x &&
        player.x - 12 < r.x + r.w &&
        prevY <= r.y + 12 &&
        player.y >= r.y
      ) {
        player.y = r.y;
        player.vy = 0;
        player.grounded = false;
        player.grinding = true;
        player.jumpsLeft = 2;
        onRail = true;
        world.score += 120 * dt * world.combo;
        world.comboTimer = 2.6;
        player.boost = Math.min(100, player.boost + 14 * dt);
        player.grindSfxTimer -= dt;
        if (player.grindSfxTimer <= 0) {
          sfx.grind();
          player.grindSfxTimer = 0.055;
        }
        if (Math.random() < 0.85) {
          particles.push({
            x: player.x - 6,
            y: r.y,
            vx: -120 - Math.random() * 140,
            vy: -30 - Math.random() * 90,
            life: 0.25,
            maxLife: 0.25,
            size: 2.8,
            color: Math.random() < 0.5 ? "#ffd166" : "#ff9f43",
          });
        }
      }
      if (r.x + r.w < -40) rails.splice(i, 1);
    }
    if (!onRail && player.grinding) {
      player.grinding = false;
      bumpCombo(0.5);
      addPopup(player.x, player.y - 74, "GRIND!", "#ffd166");
    }

    // Ground clamp
    if (player.y >= GROUND_Y) {
      if (!player.grounded && player.vy > 200) {
        spawnBurst(player.x, GROUND_Y, "#e2e8f0", 5, 70);
      }
      player.y = GROUND_Y;
      player.vy = 0;
      player.grounded = true;
      player.grinding = false;
      player.jumpsLeft = 2;
    }

    // Spawn timers
    world.spawnTimer -= dt;
    if (world.spawnTimer <= 0) spawnHazard();

    world.coinTimer -= dt;
    if (world.coinTimer <= 0) spawnCollectible();

    // Player hitbox (forgiving inner box)
    const curH = player.ducking ? player.duckH : player.h;
    const pBox = {
      x: player.x - 14,
      y: player.y - curH + 6,
      w: 28,
      h: curH - 8,
    };

    // Obstacles
    for (let i = obstacles.length - 1; i >= 0; i--) {
      const o = obstacles[i];
      o.x -= world.speed * dt;
      const oBox = {
        x: o.x + 4,
        y: o.y + 4,
        w: o.w - 8,
        h: o.h - 6,
      };
      if (rectOverlap(pBox, oBox)) {
        triggerGameOver();
        return;
      }
      if (o.x + o.w < -40) {
        obstacles.splice(i, 1);
      }
    }

    // Collectibles
    for (let i = collectibles.length - 1; i >= 0; i--) {
      const c = collectibles[i];
      c.x -= world.speed * dt;
      c.phase += dt * 4;
      const bobY = c.y + Math.sin(c.phase) * 4;
      const dx = player.x - c.x;
      const dy = (player.y - curH * 0.5) - bobY;
      if (dx * dx + dy * dy < (c.r + 22) * (c.r + 22)) {
        if (c.kind === "coin") {
          const pts = Math.round(50 * world.combo);
          world.score += pts;
          bumpCombo(0.2);
          sfx.coin();
          spawnBurst(c.x, bobY, "#ffd166", 7, 110);
          addPopup(c.x, bobY - 14, `+${pts}`, "#ffd166");
        } else {
          player.boost = Math.min(100, player.boost + 45);
          world.score += 100;
          sfx.drink();
          spawnBurst(c.x, bobY, "#2de2e6", 12, 150);
          addPopup(c.x, bobY - 14, "BOOST+", "#2de2e6");
        }
        collectibles.splice(i, 1);
        continue;
      }
      if (c.x < -30) collectibles.splice(i, 1);
    }

    updateHUD();
  }

  function drawSkyAndCity() {
    // Sunset gradient
    const sky = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
    sky.addColorStop(0, "#1c123c");
    sky.addColorStop(0.45, "#5c2765");
    sky.addColorStop(0.78, "#d95d59");
    sky.addColorStop(1, "#ffbe6b");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, GROUND_Y);

    // Sun with retro stripes
    const sunX = W * 0.72;
    const sunY = 175;
    const sunR = 76;
    ctx.save();
    const sunGrad = ctx.createLinearGradient(sunX, sunY - sunR, sunX, sunY + sunR);
    sunGrad.addColorStop(0, "#fff2a6");
    sunGrad.addColorStop(1, "#ff6b4a");
    ctx.fillStyle = sunGrad;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();

    // Sun cutouts
    ctx.fillStyle = "rgba(92, 39, 101, 0.35)";
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(sunX - sunR, sunY + 12 + i * 14, sunR * 2, 3 + i * 1.4);
    }
    ctx.restore();

    // Far skyline
    ctx.fillStyle = "#2b1648";
    for (const b of skylineFar) {
      ctx.fillRect(b.x, GROUND_Y - b.h, b.w, b.h);
    }

    // Near skyline
    ctx.fillStyle = "#190e33";
    for (const b of skylineNear) {
      const by = GROUND_Y - b.h;
      ctx.fillRect(b.x, by, b.w, b.h);
      ctx.fillStyle = "rgba(255, 209, 102, 0.36)";
      for (const win of b.windows) {
        ctx.fillRect(b.x + win.rx, by + win.ry, 6, 9);
      }
      ctx.fillStyle = "#190e33";
    }

    // Palms
    for (const p of palms) {
      ctx.save();
      const baseY = GROUND_Y - 12;
      const topX = p.x + p.lean;
      const topY = baseY - p.h;
      ctx.strokeStyle = "#140b29";
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(p.x, baseY);
      ctx.quadraticCurveTo(p.x + p.lean * 0.4, baseY - p.h * 0.55, topX, topY);
      ctx.stroke();

      ctx.strokeStyle = "#1f123d";
      ctx.lineWidth = 4;
      for (let i = -2; i <= 2; i++) {
        const ang = i * 0.52 - Math.PI * 0.5;
        ctx.beginPath();
        ctx.moveTo(topX, topY);
        ctx.quadraticCurveTo(
          topX + Math.cos(ang) * 28,
          topY + Math.sin(ang) * 18,
          topX + Math.cos(ang) * 48,
          topY + Math.sin(ang) * 32 + 18
        );
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawTrack() {
    // Grandstand / arena wall backdrop right behind the track
    ctx.fillStyle = "#16203a";
    ctx.fillRect(0, GROUND_Y - 56, W, 44);
    ctx.fillStyle = "#1f2e52";
    for (let x = -((world.roadOffset * 1.5) % 64); x < W; x += 64) {
      ctx.fillRect(x, GROUND_Y - 52, 56, 36);
      // Crowd silhouettes
      ctx.fillStyle = (Math.floor(x / 64) % 2 === 0) ? "rgba(56,189,248,0.28)" : "rgba(255,107,74,0.28)";
      ctx.fillRect(x + 8, GROUND_Y - 46, 10, 6);
      ctx.fillRect(x + 24, GROUND_Y - 44, 10, 6);
      ctx.fillRect(x + 40, GROUND_Y - 48, 10, 6);
      ctx.fillStyle = "#1f2e52";
    }

    // Top track boundary safety wall + racing curb
    ctx.fillStyle = "#cbd5e1";
    ctx.fillRect(0, GROUND_Y - 16, W, 4);
    for (let x = -((world.roadOffset) % 48); x < W; x += 48) {
      ctx.fillStyle = "#ff6b4a";
      ctx.fillRect(x, GROUND_Y - 12, 24, 12);
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(x + 24, GROUND_Y - 12, 24, 12);
    }

    // Asphalt / polished skate track surface
    const roadGrad = ctx.createLinearGradient(0, GROUND_Y, 0, H);
    roadGrad.addColorStop(0, "#1f2a44");
    roadGrad.addColorStop(0.55, "#172036");
    roadGrad.addColorStop(1, "#0d1424");
    ctx.fillStyle = roadGrad;
    ctx.fillRect(0, GROUND_Y, W, H - GROUND_Y);

    // Top & bottom neon lane boundaries
    ctx.fillStyle = "#38bdf8";
    ctx.fillRect(0, GROUND_Y, W, 3);
    ctx.fillStyle = "rgba(56, 189, 248, 0.7)";
    ctx.fillRect(0, H - 14, W, 3);

    // Bottom racing curb
    for (let x = -((world.roadOffset) % 64); x < W; x += 64) {
      ctx.fillStyle = "#ff6b4a";
      ctx.fillRect(x, H - 11, 32, 11);
      ctx.fillStyle = "#e2e8f0";
      ctx.fillRect(x + 32, H - 11, 32, 11);
    }

    // Dashed lane markings
    ctx.fillStyle = "rgba(255, 209, 102, 0.55)";
    for (let x = -world.roadOffset; x < W; x += 80) {
      ctx.fillRect(x, GROUND_Y + 42, 42, 6);
    }

    // Starting line, finish line & distance markers
    drawRaceLinesAndMarkers();

    // Subtle speed lines when boosting
    if (state === "playing" && player.boosting) {
      ctx.strokeStyle = "rgba(45, 226, 230, 0.25)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        const ly = 70 + ((i * 67 + world.elapsed * 300) % (GROUND_Y - 100));
        const lx = W - ((world.elapsed * 1400 + i * 210) % (W + 200));
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(lx + 90, ly);
        ctx.stroke();
      }
    }
  }

  function drawCheckeredBanner(x, label, color) {
    // Gantry pillar behind track
    ctx.fillStyle = "#334155";
    ctx.fillRect(x - 4, GROUND_Y - 165, 8, 165);
    // Overhead banner sign
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(x - 48, GROUND_Y - 178, 96, 30);
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.strokeRect(x - 48, GROUND_Y - 178, 96, 30);
    ctx.fillStyle = color;
    ctx.font = "900 16px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(label, x, GROUND_Y - 157);

    // Checkered stripe across track surface
    const rows = 2;
    const cols = 10;
    const cellW = 14;
    const cellH = (H - 14 - GROUND_Y) / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? "#ffffff" : "#0f172a";
        ctx.fillRect(
          x - (cellW * cols) / 2 + c * cellW,
          GROUND_Y + r * cellH,
          cellW,
          cellH
        );
      }
    }
  }

  function drawRaceLinesAndMarkers() {
    // Starting line at 0m
    const startX = player.x + (0 - world.distance) * PX_PER_METER;
    if (startX > -120 && startX < W + 120) {
      drawCheckeredBanner(startX, "START", "#38bdf8");
    }

    // Distance markers every 100m
    ctx.textAlign = "center";
    for (let m = 100; m < RACE_LENGTH; m += 100) {
      const mx = player.x + (m - world.distance) * PX_PER_METER;
      if (mx > -60 && mx < W + 60) {
        ctx.fillStyle = "#64748b";
        ctx.fillRect(mx - 2, GROUND_Y - 46, 4, 34);
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(mx - 24, GROUND_Y - 64, 48, 20);
        ctx.strokeStyle = "#ffd166";
        ctx.lineWidth = 2;
        ctx.strokeRect(mx - 24, GROUND_Y - 64, 48, 20);
        ctx.fillStyle = "#ffd166";
        ctx.font = "800 11px system-ui, sans-serif";
        ctx.fillText(`${m}m`, mx, GROUND_Y - 50);
      }
    }

    // Finish line at RACE_LENGTH
    const finishX = player.x + (RACE_LENGTH - world.distance) * PX_PER_METER;
    if (finishX > -120 && finishX < W + 120) {
      drawCheckeredBanner(finishX, "FINISH", "#ffd166");
    }
  }

  function drawRails() {
    for (const r of rails) {
      // Support legs
      ctx.fillStyle = "#64748b";
      ctx.fillRect(r.x + 12, r.y + r.h, 6, GROUND_Y - (r.y + r.h));
      ctx.fillRect(r.x + r.w - 18, r.y + r.h, 6, GROUND_Y - (r.y + r.h));
      // Metal rail bar
      const g = ctx.createLinearGradient(0, r.y, 0, r.y + r.h);
      g.addColorStop(0, "#e2e8f0");
      g.addColorStop(0.5, "#38bdf8");
      g.addColorStop(1, "#0f172a");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.roundRect(r.x, r.y, r.w, r.h, 4);
      ctx.fill();
    }
  }

  function drawObstacles() {
    for (const o of obstacles) {
      if (o.kind === "cone") {
        ctx.fillStyle = "#ff6b4a";
        ctx.beginPath();
        ctx.moveTo(o.x + o.w / 2, o.y);
        ctx.lineTo(o.x + o.w, o.y + o.h);
        ctx.lineTo(o.x, o.y + o.h);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.fillRect(o.x + 8, o.y + 16, o.w - 16, 6);
        ctx.fillStyle = "#1e293b";
        ctx.fillRect(o.x - 2, o.y + o.h - 5, o.w + 4, 5);
      } else if (o.kind === "barrier") {
        ctx.fillStyle = "#334155";
        ctx.fillRect(o.x + 4, o.y + 12, 6, o.h - 12);
        ctx.fillRect(o.x + o.w - 10, o.y + 12, 6, o.h - 12);
        ctx.fillStyle = "#ffd166";
        ctx.fillRect(o.x, o.y, o.w, 22);
        ctx.fillStyle = "#111827";
        for (let sx = 4; sx < o.w - 6; sx += 14) {
          ctx.fillRect(o.x + sx, o.y, 7, 22);
        }
      } else if (o.kind === "overhead") {
        // Vertical poles going up out of view
        ctx.fillStyle = "#475569";
        ctx.fillRect(o.x + 6, 0, 6, o.y);
        ctx.fillRect(o.x + o.w - 12, 0, 6, o.y);
        // Sign panel
        ctx.fillStyle = "#ef4444";
        ctx.beginPath();
        ctx.roundRect(o.x, o.y, o.w, o.h, 6);
        ctx.fill();
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 3;
        ctx.strokeRect(o.x + 5, o.y + 5, o.w - 10, o.h - 10);
        ctx.fillStyle = "#fff";
        ctx.font = "900 13px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("DUCK", o.x + o.w / 2, o.y + 29);
      }
    }
  }

  function drawCollectibles() {
    for (const c of collectibles) {
      const y = c.y + Math.sin(c.phase) * 4;
      ctx.save();
      if (c.kind === "coin") {
        ctx.fillStyle = "#ffd166";
        ctx.beginPath();
        ctx.arc(c.x, y, c.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#ff9f43";
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.fillStyle = "#fff7cc";
        ctx.beginPath();
        ctx.arc(c.x - 3, y - 3, 3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Energy drink can
        ctx.fillStyle = "#2de2e6";
        ctx.beginPath();
        ctx.roundRect(c.x - 9, y - 13, 18, 26, 4);
        ctx.fill();
        ctx.fillStyle = "#120d26";
        ctx.font = "900 13px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("⚡", c.x, y + 5);
      }
      ctx.restore();
    }
  }

  function drawSkater() {
    ctx.save();
    ctx.translate(player.x, player.y);

    // Contact shadow on ground
    if (player.y < GROUND_Y) {
      const scale = Math.max(0.25, 1 - (GROUND_Y - player.y) / 280);
      ctx.save();
      ctx.translate(0, GROUND_Y - player.y);
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.beginPath();
      ctx.ellipse(0, 2, 26 * scale, 6 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.rotate(player.tilt);

    // Skateboard deck
    ctx.fillStyle = "#ff6b4a";
    ctx.beginPath();
    ctx.roundRect(-24, -12, 48, 7, 4);
    ctx.fill();
    ctx.fillStyle = "#1e293b";
    ctx.fillRect(-16, -13, 32, 3);

    // Wheels
    const wheelXs = [-14, 14];
    for (const wx of wheelXs) {
      ctx.fillStyle = "#ffd166";
      ctx.beginPath();
      ctx.arc(wx, -4, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#1e293b";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(wx, -4);
      ctx.lineTo(wx + Math.cos(player.wheelAngle) * 4, -4 + Math.sin(player.wheelAngle) * 4);
      ctx.stroke();
    }

    const crouch = player.ducking ? 20 : 0;
    const bob = player.grounded ? Math.sin(world.elapsed * 16) * 2 : 0;

    // Legs
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-7, -12);
    ctx.lineTo(-10, -28 + crouch * 0.5);
    ctx.lineTo(-2, -36 + crouch + bob);
    ctx.moveTo(8, -12);
    ctx.lineTo(10, -26 + crouch * 0.5);
    ctx.lineTo(4, -36 + crouch + bob);
    ctx.stroke();

    // Fluttering scarf
    ctx.strokeStyle = "#2de2e6";
    ctx.lineWidth = 5;
    const wave = Math.sin(world.elapsed * 18) * 6;
    ctx.beginPath();
    ctx.moveTo(-4, -50 + crouch + bob);
    ctx.quadraticCurveTo(-22, -52 + crouch + wave, -38, -46 + crouch + wave * 1.4);
    ctx.stroke();

    // Torso (jacket)
    ctx.fillStyle = player.boosting ? "#2de2e6" : "#f8fafc";
    ctx.beginPath();
    ctx.roundRect(-10, -56 + crouch + bob, 22, 24, 6);
    ctx.fill();

    // Arms
    ctx.strokeStyle = "#ff9f43";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-6, -50 + crouch + bob);
    ctx.lineTo(-18, -42 + crouch + bob);
    ctx.moveTo(8, -50 + crouch + bob);
    ctx.lineTo(20, -45 + crouch + bob);
    ctx.stroke();

    // Head + helmet
    const headY = -66 + crouch + bob;
    ctx.fillStyle = "#fde68a";
    ctx.beginPath();
    ctx.arc(2, headY, 10, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#ff6b4a";
    ctx.beginPath();
    ctx.arc(2, headY - 2, 11, Math.PI, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-10, headY - 3, 24, 4);

    // Visor sunglasses
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(3, headY - 1, 9, 4);

    ctx.restore();
  }

  function drawParticlesAndPopups() {
    for (const pt of particles) {
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.textAlign = "center";
    ctx.font = "900 18px system-ui, sans-serif";
    for (const pop of popups) {
      ctx.globalAlpha = Math.max(0, pop.life / 0.75);
      ctx.fillStyle = "#0f172a";
      ctx.fillText(pop.text, pop.x + 1.5, pop.y + 1.5);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }
    ctx.globalAlpha = 1;
  }

  function render() {
    ctx.save();
    if (world.shake > 0) {
      const sx = (Math.random() - 0.5) * world.shake;
      const sy = (Math.random() - 0.5) * world.shake;
      ctx.translate(sx, sy);
    }
    drawSkyAndCity();
    drawTrack();
    drawRails();
    drawCollectibles();
    drawObstacles();
    drawSkater();
    drawParticlesAndPopups();
    ctx.restore();
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000 || 0.016);
    lastTime = now;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  // Input handlers
  window.addEventListener("keydown", (e) => {
    if (["Space", "ArrowUp", "ArrowDown", "ArrowRight"].includes(e.code)) {
      e.preventDefault();
    }
    if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
      if (!e.repeat) doJump();
    } else if (e.code === "ArrowDown" || e.code === "KeyS") {
      keys.duck = true;
    } else if (e.code === "ArrowRight" || e.code === "KeyD" || e.code === "ShiftLeft") {
      keys.boost = true;
    } else if (e.code === "KeyP" || e.code === "Escape") {
      togglePause();
    } else if (e.code === "Enter" && (state === "title" || state === "gameover")) {
      startGame();
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "ArrowDown" || e.code === "KeyS") {
      keys.duck = false;
    } else if (e.code === "ArrowRight" || e.code === "KeyD" || e.code === "ShiftLeft") {
      keys.boost = false;
    }
  });

  // Buttons
  startBtn.addEventListener("click", startGame);
  retryBtn.addEventListener("click", startGame);
  barStartBtn.addEventListener("click", () => {
    if (state === "paused") {
      togglePause();
    } else if (state !== "playing") {
      startGame();
    }
  });
  barRestartBtn.addEventListener("click", startGame);
  resumeBtn.addEventListener("click", togglePause);
  restartFromPauseBtn.addEventListener("click", startGame);
  pauseBtn.addEventListener("click", togglePause);
  muteBtn.addEventListener("click", () => {
    muted = !muted;
    muteBtn.textContent = muted ? "🔇" : "🔊";
  });

  // Touch & canvas tap
  canvas.addEventListener("pointerdown", () => {
    if (state === "playing") doJump();
  });
  touchJump.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    doJump();
  });
  touchDuck.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    keys.duck = true;
  });
  touchDuck.addEventListener("pointerup", () => (keys.duck = false));
  touchDuck.addEventListener("pointercancel", () => (keys.duck = false));
  touchBoost.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    keys.boost = true;
  });
  touchBoost.addEventListener("pointerup", () => (keys.boost = false));
  touchBoost.addEventListener("pointercancel", () => (keys.boost = false));

  // Boot
  buildParallax();
  resetRun();
  lastTime = performance.now();
  requestAnimationFrame(loop);
})();
