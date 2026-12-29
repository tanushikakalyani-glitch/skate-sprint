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
  const LEVEL_1_SPLIT_M = 180; // Section 1: Skating & Balance (0-180m), Section 2: Obstacles (180-500m)
  const PX_PER_METER = 14;
  const BEST_KEY = "skate_sprint_g0208_best";

  // UI elements
  const levelVal = document.getElementById("levelVal");
  const scoreVal = document.getElementById("scoreVal");
  const timeVal = document.getElementById("timeVal");
  const gateVal = document.getElementById("gateVal");
  const distVal = document.getElementById("distVal");
  const speedVal = document.getElementById("speedVal");
  const comboCard = document.getElementById("comboCard");
  const comboVal = document.getElementById("comboVal");
  const boostFill = document.getElementById("boostFill");
  const balanceThumb = document.getElementById("balanceThumb");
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
  const nextLevelBtn = document.getElementById("nextLevelBtn");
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
  let currentLevel = 1;
  let bestScore = Number(localStorage.getItem(BEST_KEY) || 0);
  bestVal.textContent = bestScore;

  const keys = {
    left: false,
    duck: false,
    boost: false,
    leanLeft: false,
    leanRight: false,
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

  function getRaceLength() {
    return currentLevel === 2 ? 750 : RACE_LENGTH;
  }

  function isNarrowSection() {
    if (currentLevel !== 2) return false;
    return (world.distance >= 220 && world.distance <= 380) || (world.distance >= 500 && world.distance <= 640);
  }

  function resetRun() {
    const startSpeed = currentLevel === 2 ? BASE_SPEED + 75 : BASE_SPEED;
    world = {
      speed: startSpeed,
      distance: 0,
      score: 0,
      combo: 1,
      comboTimer: 0,
      topSpeedKmh: Math.round(startSpeed * 0.078),
      spawnTimer: currentLevel === 2 ? 0.75 : 1.05,
      coinTimer: 0.7,
      roadOffset: 0,
      shake: 0,
      elapsed: 0,
      timeLeft: currentLevel === 2 ? 75 : 60,
      // Level 2 simultaneous targets
      gates: currentLevel === 2 ? [200, 400, 600] : [],
      gatesPassed: 0,
      balanceSamples: 0,
      balanceGoodSamples: 0,
    };

    player = {
      // Position
      x: 175,
      y: GROUND_Y,
      minX: 110,
      maxX: 340,
      // Velocity & movement properties
      vx: 0,
      vy: 0,
      speed: BASE_SPEED,
      moveAccel: 920,
      moveFriction: 7,
      jumpStrength: JUMP_VEL,
      doubleJumpStrength: DOUBLE_JUMP_VEL,
      // Dimensions
      w: 48,
      h: 72,
      duckH: 40,
      // State flags
      grounded: true,
      grinding: false,
      ducking: false,
      jumpsLeft: 2,
      coyoteTimer: 0,
      boost: 100,
      boosting: false,
      // Animation & balance properties
      balance: 0, // -100 (left) to +100 (right); 0 is centered
      balanceVel: 0,
      wheelAngle: 0,
      pushPhase: 0,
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

    const balancePct = world.balanceSamples > 0
      ? Math.round((world.balanceGoodSamples / world.balanceSamples) * 100)
      : 100;
    const targetsMet = currentLevel !== 2 || (world.gatesPassed >= world.gates.length && balancePct >= 60);

    const badgeEl = gameOverOverlay.querySelector(".badge");
    const headingEl = gameOverOverlay.querySelector("h2");
    if (targetsMet) {
      if (currentLevel >= 2) {
        if (badgeEl) {
          badgeEl.textContent = "VICTORY!";
          badgeEl.classList.remove("danger");
        }
        if (headingEl) headingEl.textContent = "YOU WIN!";
        if (retryBtn) retryBtn.textContent = "PLAY AGAIN";
      } else {
        if (badgeEl) {
          badgeEl.textContent = `LEVEL ${currentLevel} CLEARED!`;
          badgeEl.classList.remove("danger");
        }
        if (headingEl) headingEl.textContent = `LEVEL ${currentLevel} COMPLETED`;
        if (retryBtn) retryBtn.textContent = "RESTART RACE";
      }
    } else {
      if (badgeEl) {
        badgeEl.textContent = "TARGETS MISSED";
        badgeEl.classList.add("danger");
      }
      if (headingEl) headingEl.textContent = `GATES ${world.gatesPassed}/${world.gates.length} • BAL ${balancePct}%`;
      if (retryBtn) retryBtn.textContent = "RESTART RACE";
    }

    if (nextLevelBtn) {
      nextLevelBtn.hidden = currentLevel >= 2;
      nextLevelBtn.textContent = "CONTINUE TO LEVEL 2";
    }
    if (retryBtn) {
      retryBtn.className = currentLevel < 2 ? "secondary-btn" : "primary-btn";
    }

    finalScore.textContent = roundedScore;
    finalDist.textContent = `${getRaceLength()}m`;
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
    if (nextLevelBtn) nextLevelBtn.hidden = true;
    if (retryBtn) retryBtn.className = "primary-btn";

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
      if (nextLevelBtn && !nextLevelBtn.hidden) {
        currentLevel = 2;
      } else if (retryBtn && retryBtn.textContent === "PLAY AGAIN") {
        currentLevel = 1;
      }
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

    if (currentLevel === 2 && roll >= 0.62 && roll < 0.8) {
      // Dynamic moving barrier oscillating vertically in Level 2
      obstacles.push({
        kind: "moving_barrier",
        x,
        baseY: GROUND_Y - 76,
        y: GROUND_Y - 76,
        w: 44,
        h: 48,
        amp: 34,
        freq: 3.1,
        phase: Math.random() * Math.PI * 2,
      });
    } else if (currentLevel === 2 && roll >= 0.8 && roll < 0.94) {
      // Dynamic sweeper rolling horizontally across the track in Level 2
      obstacles.push({
        kind: "sweeper",
        x,
        y: GROUND_Y - 38,
        w: 38,
        h: 38,
        speedOffset: 110,
        phase: Math.random() * Math.PI * 2,
      });
    } else if (roll < 0.42) {
      // Cone (low jump)
      obstacles.push({
        kind: "cone",
        x,
        y: GROUND_Y - 40,
        w: 30,
        h: 40,
      });
    } else if (roll < 0.64) {
      // Traffic barrier (medium jump)
      obstacles.push({
        kind: "barrier",
        x,
        y: GROUND_Y - 52,
        w: 44,
        h: 52,
      });
    } else if (roll < 0.82) {
      // Launch ramp (skater rides up & launches)
      obstacles.push({
        kind: "ramp",
        x,
        y: GROUND_Y - 44,
        w: 88,
        h: 44,
        launched: false,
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

    const baseGap = currentLevel === 2
      ? Math.max(0.58, 1.12 - world.elapsed * 0.007)
      : Math.max(0.72, 1.42 - world.elapsed * 0.006);
    world.spawnTimer = baseGap + Math.random() * 0.42;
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
    if (levelVal) levelVal.textContent = `L${currentLevel}`;
    scoreVal.textContent = Math.floor(world.score);
    if (timeVal) {
      const t = Math.max(0, Math.ceil(world.timeLeft));
      timeVal.textContent = `${t}s`;
      timeVal.style.color = t <= 10 ? "#ff6b4a" : t <= 20 ? "#ffd166" : "#f1f5f9";
    }
    if (gateVal) {
      if (currentLevel === 2) {
        gateVal.textContent = `${world.gatesPassed}/${world.gates.length}`;
        gateVal.style.color = world.gatesPassed >= world.gates.length ? "#34d399" : "#22d3ee";
      } else {
        const pct = Math.min(100, Math.round((world.distance / getRaceLength()) * 100));
        gateVal.textContent = `${pct}%`;
        gateVal.style.color = "#38bdf8";
      }
    }
    distVal.textContent = Math.floor(world.distance) + "m";
    if (speedVal) {
      const kmh = Math.round(world.speed * 0.078);
      speedVal.textContent = `${kmh}`;
      speedVal.style.color = kmh >= 62 ? "#ff6b4a" : kmh >= 48 ? "#ffd166" : "#f1f5f9";
    }
    boostFill.style.width = `${Math.max(0, Math.min(100, player.boost))}%`;
    if (balanceThumb) {
      const pct = 50 + (player.balance / 100) * 50;
      balanceThumb.style.left = `${Math.max(0, Math.min(100, pct))}%`;
      const absB = Math.abs(player.balance);
      const bColor = absB > 70 ? "#ff6b4a" : absB > 40 ? "#ffd166" : "#34d399";
      balanceThumb.style.background = bColor;
      balanceThumb.style.boxShadow = `0 0 8px ${bColor}`;
    }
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
    world.timeLeft = Math.max(0, world.timeLeft - dt);
    if (world.timeLeft <= 0) {
      addPopup(player.x, player.y - 84, "TIME UP!", "#ff6b4a");
      triggerGameOver();
      return;
    }

    // Speed & Boost (progressive racing acceleration + hard speed limits)
    const levelSpeedBonus = currentLevel === 2 ? 90 : 0;
    const cruiseLimit = Math.min(
      MAX_SPEED + levelSpeedBonus,
      BASE_SPEED + (currentLevel === 2 ? 75 : 0) + world.elapsed * (currentLevel === 2 ? 15.5 : 12.5) + world.distance * 0.18
    );
    const hardLimit = MAX_SPEED + levelSpeedBonus + BOOST_BONUS;
    player.boosting = keys.boost && player.boost > 2;
    if (player.boosting) {
      player.boost = Math.max(0, player.boost - 34 * dt);
      const boostTarget = Math.min(hardLimit, cruiseLimit + BOOST_BONUS);
      world.speed += (boostTarget - world.speed) * Math.min(1, dt * 8.5);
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
    } else if (keys.left) {
      player.boost = Math.min(100, player.boost + 14 * dt);
      world.speed += (Math.max(BASE_SPEED * 0.65, cruiseLimit - 150) - world.speed) * Math.min(1, dt * 6);
    } else {
      player.boost = Math.min(100, player.boost + 9 * dt);
      world.speed += (cruiseLimit - world.speed) * Math.min(1, dt * 4);
    }
    world.speed = Math.max(BASE_SPEED * 0.6, Math.min(hardLimit, world.speed));

    const kmh = world.speed * 0.078;
    if (kmh > world.topSpeedKmh) world.topSpeedKmh = kmh;

    world.distance += (world.speed * dt) / PX_PER_METER;
    world.score += (world.speed * dt * 0.045) * world.combo;

    // Level 2 simultaneous targets: track balance stability & checkpoint gates
    if (currentLevel === 2) {
      world.balanceSamples += dt;
      if (Math.abs(player.balance) <= 60) {
        world.balanceGoodSamples += dt;
      }
      while (world.gatesPassed < world.gates.length && world.distance >= world.gates[world.gatesPassed]) {
        world.gatesPassed += 1;
        sfx.coin();
        spawnBurst(player.x, player.y - 45, "#34d399", 14, 180);
        addPopup(player.x, player.y - 90, `GATE ${world.gatesPassed}/${world.gates.length}!`, "#34d399");
        world.score += 150;
      }
    }

    if (world.distance >= getRaceLength()) {
      world.distance = getRaceLength();
      triggerFinish();
      return;
    }

    if (world.comboTimer > 0) {
      world.comboTimer -= dt;
      if (world.comboTimer <= 0) world.combo = 1;
    }

    // Player physics
    player.speed = world.speed;
    player.ducking = keys.duck && (player.grounded || player.grinding);

    // Horizontal skater positioning (subtle forward/back control on track)
    let moveDir = 0;
    if (keys.left) moveDir -= 1;
    if (keys.boost) moveDir += 1;
    if (moveDir !== 0) {
      player.vx += moveDir * player.moveAccel * dt;
      player.vx = Math.max(-240, Math.min(240, player.vx));
    } else {
      player.vx -= player.vx * Math.min(1, player.moveFriction * dt);
    }
    player.x = Math.max(player.minX, Math.min(player.maxX, player.x + player.vx * dt));

    const prevY = player.y;
    if (!player.grounded && !player.grinding) {
      const grav = keys.duck ? GRAVITY * 1.9 : GRAVITY;
      player.vy += grav * dt;
      player.y += player.vy * dt;
      player.coyoteTimer = Math.max(0, player.coyoteTimer - dt);
    } else {
      player.coyoteTimer = 0.09;
    }

    player.wheelAngle += world.speed * 0.048 * dt;
    player.pushPhase += (world.speed * 0.018) * dt;

    // Balance mechanic: speed, boost, grinding & movement sway balance; Q/E corrects it
    const speedFactor = (world.speed - BASE_SPEED * 0.65) / (MAX_SPEED - BASE_SPEED * 0.65);
    const levelSwayBoost = currentLevel === 2 ? (isNarrowSection() ? 32 : 18) : 0;
    const swayStrength = 18 + Math.max(0, speedFactor) * 44 + (player.boosting ? 28 : 0) + (player.grinding ? 36 : 0) + levelSwayBoost;
    const swayFreq = currentLevel === 2 ? (player.grinding ? 5.8 : 3.4) : (player.grinding ? 5.2 : 2.6);
    const swayWave = Math.sin(world.elapsed * swayFreq) * swayStrength;
    player.balanceVel += swayWave * dt * 0.65;

    // Movement slightly nudges balance
    if (moveDir !== 0) player.balanceVel += moveDir * (currentLevel === 2 ? 40 : 32) * dt;

    // Player balance correction with Q (lean left) / E (lean right)
    const correctInput = (keys.leanRight ? 1 : 0) - (keys.leanLeft ? 1 : 0);
    if (correctInput !== 0) {
      const opposingLean = Math.sign(player.balance) !== 0 && correctInput === -Math.sign(player.balance);
      const corrPower = currentLevel === 2 ? (opposingLean ? 275 : 220) : 240;
      player.balanceVel += correctInput * corrPower * dt;
    } else {
      // Gentle natural damping when not boosting/grinding
      const damp = currentLevel === 2 ? 0.35 : (player.grinding ? 0.25 : 0.7);
      player.balanceVel -= player.balance * damp * dt;
    }

    player.balanceVel *= Math.pow(0.28, dt);
    player.balance += player.balanceVel * dt;

    if (Math.abs(player.balance) >= 100) {
      player.balance = Math.sign(player.balance) * 100;
      addPopup(player.x, player.y - 84, "LOST BALANCE!", "#ff6b4a");
      triggerGameOver();
      return;
    }

    // Award points for maintaining steady balance
    if (Math.abs(player.balance) <= 35) {
      world.score += 18 * dt * world.combo;
    }

    const baseTilt = player.grinding ? -0.06 : player.boosting ? 0.14 : player.ducking ? 0.08 : 0;
    const balanceTilt = (player.balance / 100) * 0.28;
    const targetTilt = baseTilt + balanceTilt;
    player.tilt += (targetTilt - player.tilt) * Math.min(1, dt * 10);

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

    // Spawn timers (Level 1 Section 1 is obstacle-free for learning skating & balance)
    const obstacleStartM = currentLevel === 1 ? LEVEL_1_SPLIT_M : 40;
    if (world.distance >= obstacleStartM) {
      world.spawnTimer -= dt;
      if (world.spawnTimer <= 0) spawnHazard();
    }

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
    if (player.invuln > 0) player.invuln = Math.max(0, player.invuln - dt);

    for (let i = obstacles.length - 1; i >= 0; i--) {
      const o = obstacles[i];
      o.x -= world.speed * dt;
      if (o.kind === "moving_barrier") {
        o.phase += o.freq * dt;
        o.y = Math.min(GROUND_Y - o.h, o.baseY + Math.sin(o.phase) * o.amp);
      } else if (o.kind === "sweeper") {
        o.phase += 4.2 * dt;
        o.x -= Math.cos(o.phase) * o.speedOffset * dt;
      }
      if (o.kind === "ramp") {
        // Ride up ramp slope and launch cleanly into the air
        if (
          !o.launched &&
          player.x + 12 > o.x &&
          player.x - 10 < o.x + o.w &&
          player.y >= o.y &&
          player.vy >= -40
        ) {
          o.launched = true;
          player.vy = -720;
          player.grounded = false;
          player.grinding = false;
          player.jumpsLeft = 1;
          player.balanceVel += (Math.random() < 0.5 ? -1 : 1) * 35;
          sfx.jump(true);
          spawnBurst(player.x, player.y, "#38bdf8", 12, 160);
          addPopup(player.x, player.y - 78, "RAMP! +75", "#38bdf8");
          world.score += 75 * world.combo;
          bumpCombo(0.3);
        }
      } else {
        const oBox = {
          x: o.x + 4,
          y: o.y + 4,
          w: o.w - 8,
          h: o.h - 6,
        };
        if (player.invuln <= 0 && rectOverlap(pBox, oBox)) {
          // Collision consequences: deduct points, reduce speed, knock balance
          player.invuln = 0.85;
          world.score = Math.max(0, world.score - 100);
          world.speed = Math.max(BASE_SPEED * 0.6, world.speed * 0.68);
          world.combo = 1;
          world.comboTimer = 0;
          world.shake = 10;
          sfx.crash();

          const dir = player.balance === 0 ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(player.balance);
          const knock = o.kind === "cone" ? 42 : o.kind === "barrier" ? 58 : 50;
          player.balance += dir * knock;
          player.balanceVel += dir * 65;

          spawnBurst(player.x, player.y - 26, "#ff6b4a", 16, 200);
          addPopup(player.x, player.y - 82, "HIT! -100", "#ff6b4a");

          if (Math.abs(player.balance) >= 100) {
            player.balance = Math.sign(player.balance) * 100;
            triggerGameOver();
            return;
          }
        }
      }
      // Award points for cleanly avoiding an obstacle
      if (o.kind !== "ramp" && !o.passed && o.x + o.w < player.x - 16) {
        o.passed = true;
        const dodgePts = Math.round(40 * world.combo);
        world.score += dodgePts;
        addPopup(player.x, player.y - 76, `DODGE +${dodgePts}`, "#34d399");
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

    // Level 2 narrow track shoulders (visual squeeze)
    if (isNarrowSection()) {
      ctx.fillStyle = "rgba(255, 107, 74, 0.28)";
      ctx.fillRect(0, GROUND_Y, W, 16);
      ctx.fillRect(0, H - 30, W, 16);
      ctx.fillStyle = "#ff6b4a";
      ctx.fillRect(0, GROUND_Y + 15, W, 3);
      ctx.fillRect(0, H - 32, W, 3);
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

    // Level 1 Section 2 boundary marker at 180m
    if (currentLevel === 1) {
      const splitX = player.x + (LEVEL_1_SPLIT_M - world.distance) * PX_PER_METER;
      if (splitX > -120 && splitX < W + 120) {
        drawCheckeredBanner(splitX, "STEP 2", "#ff6b4a");
      }
    }

    // Level 2 checkpoint gates
    if (currentLevel === 2) {
      for (let i = 0; i < world.gates.length; i++) {
        const gm = world.gates[i];
        const gx = player.x + (gm - world.distance) * PX_PER_METER;
        if (gx > -120 && gx < W + 120) {
          const passed = i < world.gatesPassed;
          drawCheckeredBanner(gx, passed ? "PASSED" : `GATE ${i + 1}`, passed ? "#34d399" : "#22d3ee");
        }
      }
    }

    // Distance markers every 100m
    const totalLen = getRaceLength();
    ctx.textAlign = "center";
    for (let m = 100; m < totalLen; m += 100) {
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

    // Finish line at totalLen
    const finishX = player.x + (totalLen - world.distance) * PX_PER_METER;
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
      } else if (o.kind === "ramp") {
        ctx.fillStyle = "#334155";
        ctx.beginPath();
        ctx.moveTo(o.x, o.y + o.h);
        ctx.lineTo(o.x + o.w, o.y);
        ctx.lineTo(o.x + o.w, o.y + o.h);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(o.x, o.y + o.h);
        ctx.lineTo(o.x + o.w, o.y);
        ctx.stroke();
        ctx.fillStyle = "#ffd166";
        ctx.fillRect(o.x + o.w - 14, o.y + 8, 6, o.h - 8);
      } else if (o.kind === "moving_barrier") {
        ctx.fillStyle = "#0f172a";
        ctx.fillRect(o.x, o.y, o.w, o.h);
        ctx.strokeStyle = "#ff6b4a";
        ctx.lineWidth = 3;
        ctx.strokeRect(o.x + 2, o.y + 2, o.w - 4, o.h - 4);
        ctx.fillStyle = "#ff6b4a";
        for (let sy = 6; sy < o.h - 6; sy += 12) {
          ctx.fillRect(o.x + 6, o.y + sy, o.w - 12, 5);
        }
        ctx.fillStyle = "#ffd166";
        ctx.beginPath();
        ctx.arc(o.x + o.w / 2, o.y + o.h / 2, 5, 0, Math.PI * 2);
        ctx.fill();
      } else if (o.kind === "sweeper") {
        ctx.fillStyle = "#ef4444";
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(o.x + o.w / 2, o.y + o.h / 2, o.w / 2 - 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ffd166";
        ctx.beginPath();
        ctx.arc(o.x + o.w / 2, o.y + o.h / 2, 7, 0, Math.PI * 2);
        ctx.fill();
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
    if (player.invuln > 0 && Math.floor(player.invuln * 16) % 2 === 0) {
      ctx.globalAlpha = 0.48;
    }

    // Ground contact shadow
    if (player.y < GROUND_Y) {
      const scale = Math.max(0.28, 1 - (GROUND_Y - player.y) / 280);
      ctx.save();
      ctx.translate(0, GROUND_Y - player.y);
      ctx.fillStyle = "rgba(0,0,0,0.4)";
      ctx.beginPath();
      ctx.ellipse(0, 2, 28 * scale, 6 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.fillStyle = "rgba(0,0,0,0.38)";
      ctx.beginPath();
      ctx.ellipse(0, 2, 28, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.rotate(player.tilt);

    // Soft visibility halo when boosting or grinding
    if (player.boosting || player.grinding) {
      ctx.save();
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = player.grinding ? "#ffd166" : "#22d3ee";
      ctx.beginPath();
      ctx.ellipse(0, -34, 34, 42, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Skateboard deck with curved nose/tail
    ctx.fillStyle = "#ff6b4a";
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-29, -14);
    ctx.quadraticCurveTo(-24, -10, -16, -10);
    ctx.lineTo(16, -10);
    ctx.quadraticCurveTo(24, -10, 29, -14);
    ctx.lineTo(27, -18);
    ctx.quadraticCurveTo(22, -14, 15, -14);
    ctx.lineTo(-15, -14);
    ctx.quadraticCurveTo(-22, -14, -27, -18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Grip tape stripe
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(-16, -14.5, 32, 2.5);

    // Trucks
    ctx.fillStyle = "#cbd5e1";
    ctx.fillRect(-17, -10, 6, 4);
    ctx.fillRect(11, -10, 6, 4);

    // Spinning wheels
    const wheelXs = [-14, 14];
    for (const wx of wheelXs) {
      ctx.fillStyle = "#ffd166";
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(wx, -4.5, 4.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(wx, -4.5);
      ctx.lineTo(wx + Math.cos(player.wheelAngle) * 4, -4.5 + Math.sin(player.wheelAngle) * 4);
      ctx.stroke();
    }

    const crouch = player.ducking ? 22 : 0;
    const stride = (player.grounded && !player.ducking) ? Math.sin(player.pushPhase) : 0;
    const bob = (player.grounded && !player.ducking) ? Math.abs(Math.sin(player.pushPhase)) * -3.5 : 0;
    const hipY = -36 + crouch + bob;

    // Back leg (subtle push stride when cruising)
    const backFootX = -8 + (player.boosting ? stride * 7 : stride * 3);
    const backFootY = -14 + Math.max(0, stride * -3);
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 7;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(-4, hipY);
    ctx.lineTo(-10, (hipY - 14) * 0.5 + 2);
    ctx.lineTo(backFootX, backFootY);
    ctx.stroke();

    // Front leg
    ctx.strokeStyle = "#334155";
    ctx.beginPath();
    ctx.moveTo(5, hipY);
    ctx.lineTo(12, (hipY - 14) * 0.5 + 2);
    ctx.lineTo(10, -14);
    ctx.stroke();

    // Sneakers
    ctx.fillStyle = "#38bdf8";
    ctx.fillRect(backFootX - 4, backFootY - 4, 11, 5);
    ctx.fillRect(6, -18, 11, 5);

    // Flowing scarf
    const wave = Math.sin(world.elapsed * 18) * 6;
    ctx.strokeStyle = "#22d3ee";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-4, hipY - 16);
    ctx.quadraticCurveTo(-24, hipY - 20 + wave, -44, hipY - 13 + wave * 1.3);
    ctx.stroke();

    // Torso (sport jersey with dark outline)
    const torsoY = hipY - 24;
    ctx.fillStyle = player.boosting ? "#22d3ee" : "#f8fafc";
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-11, torsoY, 24, 26, 7);
    ctx.fill();
    ctx.stroke();

    // Racing stripe on jersey
    ctx.fillStyle = "#ff6b4a";
    ctx.fillRect(-2, torsoY + 2, 6, 22);

    // Arms (dynamic balance pose)
    const armSwing = stride * 5;
    ctx.strokeStyle = "#ff9f43";
    ctx.lineWidth = 5.5;
    ctx.beginPath();
    ctx.moveTo(-6, torsoY + 6);
    ctx.lineTo(-20, torsoY + 14 + armSwing);
    ctx.moveTo(10, torsoY + 6);
    ctx.lineTo(24, torsoY + 10 - armSwing);
    ctx.stroke();

    // Head + helmet + visor
    const headY = torsoY - 11;
    ctx.fillStyle = "#fde68a";
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(3, headY, 10.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Helmet
    ctx.fillStyle = "#ff6b4a";
    ctx.beginPath();
    ctx.arc(3, headY - 2, 11.5, Math.PI * 0.95, Math.PI * 2.05);
    ctx.fill();
    ctx.stroke();
    ctx.fillRect(-9, headY - 3, 25, 4);

    // Sport visor sunglasses
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(4, headY - 1, 10, 4.5);
    ctx.fillStyle = "#38bdf8";
    ctx.fillRect(6, headY, 4, 2);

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

    // Balance warning overlay when close to losing control
    if (state === "playing" && Math.abs(player.balance) >= 68) {
      const pulse = 0.55 + Math.sin(world.elapsed * 16) * 0.45;
      const fixKey = player.balance > 0 ? "Q" : "E";
      const label = `⚠ BALANCE! PRESS ${fixKey}`;

      // Subtle red edge glow when critical
      if (Math.abs(player.balance) >= 78) {
        ctx.save();
        ctx.strokeStyle = `rgba(255, 107, 74, ${0.35 + pulse * 0.35})`;
        ctx.lineWidth = 10;
        ctx.strokeRect(5, 5, W - 10, H - 10);
        ctx.restore();
      }

      // Floating directional warning pill above the skater
      ctx.save();
      ctx.globalAlpha = 0.7 + pulse * 0.3;
      const wx = Math.max(95, Math.min(W - 95, player.x));
      const wy = Math.max(88, player.y - 104);
      ctx.fillStyle = "#dc2626";
      ctx.beginPath();
      ctx.roundRect(wx - 82, wy - 14, 164, 24, 999);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.font = "900 11px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(label, wx, wy + 2);
      ctx.restore();
    }

    // Level 1 / Level 2 on-screen banner (top-center of canvas)
    if (state === "playing") {
      let title;
      let hint;
      let accent;
      if (currentLevel === 2) {
        const balPct = world.balanceSamples > 0
          ? Math.round((world.balanceGoodSamples / world.balanceSamples) * 100)
          : 100;
        const gateText = `Gates: ${world.gatesPassed}/${world.gates.length}`;
        const balText = `Balance: ${balPct}% (need 60%)`;
        if (isNarrowSection()) {
          title = "LEVEL 2 • NARROW TRACK SECTION";
          hint = `${gateText}  •  ${balText}  •  Use Q / E`;
          accent = "#ff6b4a";
        } else {
          title = "LEVEL 2 • DUAL TARGETS";
          hint = `${gateText}  •  ${balText}`;
          accent = (balPct >= 60) ? "#34d399" : "#ffd166";
        }
      } else if (world.distance < 90) {
        title = "TUTORIAL 1/4 • ACCELERATE";
        hint = "Hold → / D to accelerate & boost  •  ← / A to slow down";
        accent = "#38bdf8";
      } else if (world.distance < LEVEL_1_SPLIT_M) {
        title = "TUTORIAL 2/4 • MAINTAIN BALANCE";
        hint = "Keep the BALANCE meter centered using Q (left) and E (right)";
        accent = "#34d399";
      } else if (world.distance < 380) {
        title = "TUTORIAL 3/4 • AVOID OBSTACLES";
        hint = "Jump cones/barriers (Space/W)  •  Duck signs (↓/S)  •  Ride ramps";
        accent = "#ff6b4a";
      } else {
        title = "TUTORIAL 4/4 • REACH THE FINISH LINE";
        hint = `Final sprint! Cross the checkered FINISH line at ${RACE_LENGTH}m`;
        accent = "#ffd166";
      }

      ctx.save();
      ctx.fillStyle = "rgba(7, 17, 32, 0.78)";
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(W / 2 - 235, 14, 470, 48, 12);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = "center";
      ctx.fillStyle = accent;
      ctx.font = "900 13px system-ui, sans-serif";
      ctx.fillText(title, W / 2, 34);
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "600 12px system-ui, sans-serif";
      ctx.fillText(hint, W / 2, 52);
      ctx.restore();
    }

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
    } else if (e.code === "ArrowLeft" || e.code === "KeyA") {
      keys.left = true;
    } else if (e.code === "ArrowDown" || e.code === "KeyS") {
      keys.duck = true;
    } else if (e.code === "ArrowRight" || e.code === "KeyD" || e.code === "ShiftLeft") {
      keys.boost = true;
    } else if (e.code === "KeyQ") {
      keys.leanLeft = true;
    } else if (e.code === "KeyE") {
      keys.leanRight = true;
    } else if (e.code === "KeyP" || e.code === "Escape") {
      togglePause();
    } else if (e.code === "Enter" && (state === "title" || state === "gameover")) {
      if (state === "gameover" && nextLevelBtn && !nextLevelBtn.hidden) {
        currentLevel = 2;
      } else if (state === "gameover" && retryBtn && retryBtn.textContent === "PLAY AGAIN") {
        currentLevel = 1;
      }
      startGame();
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "ArrowLeft" || e.code === "KeyA") {
      keys.left = false;
    } else if (e.code === "ArrowDown" || e.code === "KeyS") {
      keys.duck = false;
    } else if (e.code === "KeyQ") {
      keys.leanLeft = false;
    } else if (e.code === "KeyE") {
      keys.leanRight = false;
    } else if (e.code === "ArrowRight" || e.code === "KeyD" || e.code === "ShiftLeft") {
      keys.boost = false;
    }
  });

  // Buttons
  startBtn.addEventListener("click", () => {
    currentLevel = 1;
    startGame();
  });
  retryBtn.addEventListener("click", () => {
    if (retryBtn.textContent === "PLAY AGAIN") currentLevel = 1;
    startGame();
  });
  if (nextLevelBtn) {
    nextLevelBtn.addEventListener("click", () => {
      currentLevel = 2;
      startGame();
    });
  }
  barStartBtn.addEventListener("click", () => {
    if (state === "paused") {
      togglePause();
    } else if (state !== "playing") {
      startGame();
    }
  });
  barRestartBtn.addEventListener("click", () => {
    currentLevel = 1;
    startGame();
  });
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
