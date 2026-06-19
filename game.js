(() => {
  "use strict";

  // -------- Setup --------
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;

  const GROUND_Y = H - 70;
  const GRAVITY = 0.62;
  const JUMP_VELOCITY = -11.5;
  const HOLD_BOOST = -0.55;
  const MAX_HOLD_FRAMES = 14;

  // UI elements
  const scoreEl = document.getElementById("score");
  const bestEl = document.getElementById("best");
  const finalScoreEl = document.getElementById("final-score");
  const finalBestEl = document.getElementById("final-best");
  const newBestEl = document.getElementById("new-best");
  const startScreen = document.getElementById("screen-start");
  const overScreen = document.getElementById("screen-over");
  const playBtn = document.getElementById("play");
  const restartBtn = document.getElementById("restart");
  const soundBtn = document.getElementById("sound");
  const soundOnEl = document.getElementById("sound-on");
  const soundOffEl = document.getElementById("sound-off");

  // Best score (localStorage)
  const BEST_KEY = "neon-dash:best";
  let best = Number(localStorage.getItem(BEST_KEY) || 0);
  bestEl.textContent = best;

  // -------- Audio --------
  let audioCtx = null;
  let soundOn = true;

  function ensureAudio() {
    if (!audioCtx) {
      try {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      } catch (_) {
        audioCtx = null;
      }
    }
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
  }

  function tone({ freq = 440, type = "square", dur = 0.1, vol = 0.15, slide = 0 }) {
    if (!soundOn || !audioCtx) return;
    const t = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  const sfx = {
    jump: () => tone({ freq: 520, type: "square", dur: 0.12, vol: 0.12, slide: 300 }),
    land: () => tone({ freq: 220, type: "triangle", dur: 0.08, vol: 0.08 }),
    score: () => {
      tone({ freq: 880, type: "triangle", dur: 0.07, vol: 0.1 });
      setTimeout(() => tone({ freq: 1320, type: "triangle", dur: 0.09, vol: 0.1 }), 60);
    },
    milestone: () => {
      tone({ freq: 660, type: "square", dur: 0.08, vol: 0.1 });
      setTimeout(() => tone({ freq: 880, type: "square", dur: 0.08, vol: 0.1 }), 70);
      setTimeout(() => tone({ freq: 1320, type: "square", dur: 0.12, vol: 0.1 }), 140);
    },
    hit: () => {
      tone({ freq: 180, type: "sawtooth", dur: 0.25, vol: 0.18, slide: -120 });
      tone({ freq: 90, type: "square", dur: 0.3, vol: 0.12, slide: -40 });
    },
  };

  // -------- Game state --------
  const STATE = { IDLE: 0, PLAY: 1, OVER: 2 };
  let state = STATE.IDLE;

  const player = {
    x: 110,
    y: GROUND_Y - 40,
    w: 36,
    h: 40,
    vy: 0,
    onGround: true,
    holdFrames: 0,
    holding: false,
    trail: [],
    squash: 1,
    rot: 0,
  };

  let obstacles = [];
  let particles = [];
  let popups = [];
  let groundOffset = 0;
  let stars = [];

  // World params that ramp up
  let speed = 5.5; // base px per frame
  let spawnTimer = 0;
  let spawnInterval = 90; // frames
  let score = 0;
  let displayScore = 0;
  let frame = 0;
  let lastMilestone = 0;
  let shakeFrames = 0;

  // Generate parallax stars
  for (let i = 0; i < 60; i++) {
    stars.push({
      x: Math.random() * W,
      y: Math.random() * (GROUND_Y - 20),
      r: Math.random() * 1.4 + 0.3,
      s: Math.random() * 0.6 + 0.2,
      c: Math.random() < 0.3 ? "#ff2bd6" : "#00f0ff",
    });
  }

  // -------- Input --------
  function press() {
    ensureAudio();
    if (state === STATE.IDLE) startGame();
    else if (state === STATE.OVER) startGame();
    else if (state === STATE.PLAY) {
      if (player.onGround) {
        player.vy = JUMP_VELOCITY;
        player.onGround = false;
        player.holdFrames = 0;
        player.holding = true;
        player.squash = 0.7;
        sfx.jump();
        burst(player.x + player.w / 2, GROUND_Y, 10, "cyan");
      }
    }
  }

  function release() {
    if (state === STATE.PLAY) player.holding = false;
  }

  window.addEventListener("keydown", (e) => {
    if (e.code === "Space" || e.code === "ArrowUp") {
      e.preventDefault();
      press();
    }
    if (e.code === "KeyM") toggleSound();
  });
  window.addEventListener("keyup", (e) => {
    if (e.code === "Space" || e.code === "ArrowUp") {
      e.preventDefault();
      release();
    }
  });
  canvas.addEventListener("mousedown", press);
  canvas.addEventListener("mouseup", release);
  canvas.addEventListener("touchstart", (e) => { e.preventDefault(); press(); }, { passive: false });
  canvas.addEventListener("touchend", (e) => { e.preventDefault(); release(); }, { passive: false });
  playBtn.addEventListener("click", () => { ensureAudio(); startGame(); });
  restartBtn.addEventListener("click", () => { ensureAudio(); startGame(); });
  soundBtn.addEventListener("click", toggleSound);

  function toggleSound() {
    soundOn = !soundOn;
    soundOnEl.classList.toggle("hidden", !soundOn);
    soundOffEl.classList.toggle("hidden", soundOn);
    if (soundOn) ensureAudio();
  }

  // -------- Game flow --------
  function startGame() {
    state = STATE.PLAY;
    startScreen.classList.add("hidden");
    overScreen.classList.add("hidden");
    newBestEl.classList.add("hidden");
    obstacles = [];
    particles = [];
    popups = [];
    player.x = 110;
    player.y = GROUND_Y - player.h;
    player.vy = 0;
    player.onGround = true;
    player.holding = false;
    player.trail = [];
    speed = 5.5;
    spawnInterval = 90;
    spawnTimer = 60;
    score = 0;
    displayScore = 0;
    frame = 0;
    lastMilestone = 0;
    shakeFrames = 0;
  }

  function endGame() {
    if (state !== STATE.PLAY) return;
    state = STATE.OVER;
    sfx.hit();
    burst(player.x + player.w / 2, player.y + player.h / 2, 40, "pink");
    burst(player.x + player.w / 2, player.y + player.h / 2, 20, "yellow");
    shakeFrames = 18;
    canvas.classList.add("shake");
    setTimeout(() => canvas.classList.remove("shake"), 360);

    const isBest = score > best;
    if (isBest) {
      best = score;
      localStorage.setItem(BEST_KEY, String(best));
    }
    bestEl.textContent = best;
    finalScoreEl.textContent = score;
    finalBestEl.textContent = best;
    newBestEl.classList.toggle("hidden", !isBest);
    setTimeout(() => {
      if (state === STATE.OVER) overScreen.classList.remove("hidden");
    }, 500);
  }

  // -------- Obstacles --------
  function spawnObstacle() {
    const kind = Math.random();
    if (kind < 0.6) {
      // ground spike
      const h = 28 + Math.random() * 26;
      const w = 18 + Math.random() * 12;
      obstacles.push({
        type: "spike",
        x: W + 20,
        y: GROUND_Y - h,
        w,
        h,
        hue: Math.random() < 0.5 ? "cyan" : "pink",
      });
    } else if (kind < 0.85) {
      // tall block
      const h = 40 + Math.random() * 30;
      const w = 24 + Math.random() * 14;
      obstacles.push({
        type: "block",
        x: W + 20,
        y: GROUND_Y - h,
        w,
        h,
        hue: "cyan",
      });
    } else {
      // floating bar - must jump early
      const w = 60 + Math.random() * 40;
      const h = 14;
      const y = GROUND_Y - 70 - Math.random() * 30;
      obstacles.push({
        type: "bar",
        x: W + 20,
        y,
        w,
        h,
        hue: "pink",
      });
    }
  }

  // -------- Particles --------
  function burst(x, y, n, color) {
    const palette = {
      cyan: ["#00f0ff", "#7df9ff"],
      pink: ["#ff2bd6", "#ff8be0"],
      yellow: ["#fff95a", "#ffd86b"],
    }[color] || ["#ffffff"];

    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = Math.random() * 4 + 1.2;
      particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 1,
        life: 30 + Math.random() * 20,
        max: 50,
        size: Math.random() * 2.5 + 1,
        color: palette[i % palette.length],
        g: 0.12,
      });
    }
  }

  function popup(x, y, text, color) {
    popups.push({ x, y, text, life: 40, max: 40, color });
  }

  // -------- Update --------
  function update() {
    frame++;

    if (state === STATE.PLAY) {
      // Difficulty ramp
      const t = frame / 60; // seconds
      speed = 5.5 + t * 0.18;
      spawnInterval = Math.max(42, 90 - t * 0.6);

      // Score
      score = Math.floor(frame / 6) + obstacles.filter((o) => o.passed).length * 5;
      // smooth display
      displayScore += (score - displayScore) * 0.2;
      scoreEl.textContent = Math.floor(displayScore);

      // Milestone every 100
      if (score - lastMilestone >= 100) {
        lastMilestone = Math.floor(score / 100) * 100;
        sfx.milestone();
        burst(player.x + player.w / 2, player.y, 18, "yellow");
        popup(player.x + player.w / 2, player.y - 20, `+${lastMilestone}`, "yellow");
      }

      // Spawn
      spawnTimer--;
      if (spawnTimer <= 0) {
        spawnObstacle();
        spawnTimer = spawnInterval * (0.7 + Math.random() * 0.6);
      }

      // Player physics
      if (player.holding && !player.onGround && player.holdFrames < MAX_HOLD_FRAMES) {
        player.vy += HOLD_BOOST;
        player.holdFrames++;
      }
      player.vy += GRAVITY;
      player.y += player.vy;

      // Ground
      if (player.y + player.h >= GROUND_Y) {
        if (!player.onGround) {
          sfx.land();
          burst(player.x + player.w / 2, GROUND_Y, 8, "cyan");
          player.squash = 1.35;
        }
        player.y = GROUND_Y - player.h;
        player.vy = 0;
        player.onGround = true;
        player.holding = false;
      } else {
        player.onGround = false;
      }

      // Squash recovery
      player.squash += (1 - player.squash) * 0.2;
      player.rot += (player.onGround ? 0 : Math.min(player.vy, 6) * 0.005);

      // Trail
      if (!player.onGround && frame % 2 === 0) {
        player.trail.push({ x: player.x + player.w / 2, y: player.y + player.h, life: 18, max: 18 });
      }
      player.trail = player.trail.filter((t) => {
        t.life--;
        return t.life > 0;
      });

      // Move obstacles
      for (const o of obstacles) {
        o.x -= speed;
        if (!o.passed && o.x + o.w < player.x) {
          o.passed = true;
          sfx.score();
          burst(o.x + o.w / 2, o.y + o.h / 2, 6, "yellow");
        }
      }
      obstacles = obstacles.filter((o) => o.x + o.w > -20);

      // Collisions
      const px = player.x + 4;
      const py = player.y + 4;
      const pw = player.w - 8;
      const ph = player.h - 6;
      for (const o of obstacles) {
        if (o.type === "bar") {
          if (px < o.x + o.w && px + pw > o.x && py < o.y + o.h && py + ph > o.y) {
            endGame();
            return;
          }
        } else {
          if (px < o.x + o.w && px + pw > o.x && py + ph > o.y) {
            endGame();
            return;
          }
        }
      }

      // Ground scroll
      groundOffset = (groundOffset + speed) % 40;
    }

    // Particles
    for (const p of particles) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += p.g;
      p.life--;
    }
    particles = particles.filter((p) => p.life > 0);

    // Popups
    for (const pp of popups) {
      pp.y -= 1.2;
      pp.life--;
    }
    popups = popups.filter((pp) => pp.life > 0);

    // Stars
    for (const s of stars) {
      s.x -= s.s * (state === STATE.PLAY ? speed * 0.25 : 1.2);
      if (s.x < 0) {
        s.x = W;
        s.y = Math.random() * (GROUND_Y - 20);
      }
    }

    if (shakeFrames > 0) shakeFrames--;
  }

  // -------- Render --------
  function draw() {
    // Clear
    ctx.clearRect(0, 0, W, H);

    // Background gradient
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#0a0f24");
    bg.addColorStop(0.7, "#05060d");
    bg.addColorStop(1, "#03030a");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Stars
    for (const s of stars) {
      ctx.globalAlpha = 0.6;
      ctx.fillStyle = s.c;
      ctx.fillRect(s.x, s.y, s.r, s.r);
    }
    ctx.globalAlpha = 1;

    // Distant city silhouette
    ctx.fillStyle = "rgba(0, 240, 255, 0.05)";
    for (let i = 0; i < 8; i++) {
      const bx = ((i * 130 - groundOffset * 0.3) % (W + 130) + W + 130) % (W + 130) - 60;
      const bh = 30 + (i * 17) % 60;
      ctx.fillRect(bx, GROUND_Y - bh, 80, bh);
    }

    // Ground grid
    ctx.strokeStyle = "rgba(0, 240, 255, 0.18)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, GROUND_Y + 0.5);
    ctx.lineTo(W, GROUND_Y + 0.5);
    ctx.stroke();

    ctx.strokeStyle = "rgba(0, 240, 255, 0.10)";
    for (let i = -1; i < 24; i++) {
      const x = i * 40 - groundOffset;
      ctx.beginPath();
      ctx.moveTo(x, GROUND_Y);
      ctx.lineTo(x - 14, H);
      ctx.stroke();
    }

    // Horizon glow
    const glow = ctx.createLinearGradient(0, GROUND_Y - 30, 0, GROUND_Y + 2);
    glow.addColorStop(0, "rgba(0, 240, 255, 0)");
    glow.addColorStop(1, "rgba(0, 240, 255, 0.35)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, GROUND_Y - 30, W, 32);

    // Obstacles
    for (const o of obstacles) {
      const color = o.hue === "pink" ? "#ff2bd6" : "#00f0ff";
      ctx.save();
      ctx.shadowColor = color;
      ctx.shadowBlur = 18;
      ctx.fillStyle = color;
      if (o.type === "spike") {
        ctx.beginPath();
        ctx.moveTo(o.x, o.y + o.h);
        ctx.lineTo(o.x + o.w / 2, o.y);
        ctx.lineTo(o.x + o.w, o.y + o.h);
        ctx.closePath();
        ctx.fill();
      } else if (o.type === "block") {
        ctx.fillRect(o.x, o.y, o.w, o.h);
        // inner highlight
        ctx.shadowBlur = 0;
        ctx.fillStyle = "rgba(0,0,0,0.35)";
        ctx.fillRect(o.x + 4, o.y + 4, o.w - 8, o.h - 8);
      } else {
        ctx.fillRect(o.x, o.y, o.w, o.h);
        ctx.shadowBlur = 0;
        ctx.fillStyle = "rgba(0,0,0,0.35)";
        ctx.fillRect(o.x + 4, o.y + 3, o.w - 8, o.h - 6);
      }
      ctx.restore();
    }

    // Player trail
    for (const t of player.trail) {
      const a = t.life / t.max;
      ctx.fillStyle = `rgba(0, 240, 255, ${a * 0.5})`;
      ctx.fillRect(t.x - 2, t.y - 2, 4, 4);
    }

    // Player
    const px = player.x;
    const py = player.y;
    const pw = player.w;
    const ph = player.h;
    const sx = pw * (1 + (1 - player.squash) * 0.4);
    const sy = ph * player.squash;
    const ox = px - (sx - pw) / 2;
    const oy = py + (ph - sy);

    ctx.save();
    const cx = px + pw / 2;
    const cy = oy + sy / 2;
    ctx.translate(cx, cy);
    ctx.rotate(player.rot * 0.05);

    // Outer glow
    ctx.shadowColor = "#00f0ff";
    ctx.shadowBlur = 24;
    ctx.fillStyle = "#00f0ff";
    ctx.fillRect(-sx / 2, -sy / 2, sx, sy);

    // Core
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#e6f9ff";
    ctx.fillRect(-sx / 2 + 6, -sy / 2 + 6, sx - 12, sy - 12);

    // Eye line
    ctx.fillStyle = "#00f0ff";
    ctx.fillRect(-sx / 2 + 6, -sy / 2 + 6, sx - 12, 2);

    ctx.restore();

    // Particles
    for (const p of particles) {
      const a = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = a;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;

    // Popups
    ctx.textAlign = "center";
    ctx.font = "bold 18px Segoe UI, system-ui, sans-serif";
    for (const pp of popups) {
      const a = pp.life / pp.max;
      ctx.fillStyle = pp.color;
      ctx.shadowColor = pp.color;
      ctx.shadowBlur = 10;
      ctx.globalAlpha = a;
      ctx.fillText(pp.text, pp.x, pp.y);
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  }

  // -------- Loop --------
  function loop() {
    update();
    draw();
    requestAnimationFrame(loop);
  }
  loop();
})();
