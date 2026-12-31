/* ==========================================================================
   2026 → 2027 跨年倒计时
   - 距新年 10 秒：全屏数字 10→1，并播放从原曲 0:53 裁切的 60 秒音频
   - 00:00:00：音乐到达原曲 1:03 高潮，同时开始放烟花
   - 00:00:30：烟花结束，20 秒后（00:00:50）整场结束
   ========================================================================== */
(function () {
  'use strict';
  if (window.__NY2027_INIT__) return;
  window.__NY2027_INIT__ = true;

  var T0 = Date.parse('2027-01-01T00:00:00+08:00');
  var T10 = T0 - 10000;
  var FW_END = T0 + 30000;
  var END = T0 + 50000;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var base = /^\/acns(\/|$)/.test(location.pathname) ? '/acns/' : '/';
  var CLIP = base + 'assets/audio/newyear-2027-countdown.mp3';

  var now = Date.now();
  var theme = document.getElementById('nyHomeTheme');
  var navItem = document.getElementById('nyNavItem');
  if (now >= END) { if (theme) theme.remove(); if (navItem) navItem.remove(); return; }
  try {
    if (sessionStorage.getItem('ny2027_skipped') === '1') { if (theme) theme.remove(); if (navItem) navItem.remove(); return; }
  } catch (e) {}

  var themeRefs = null;
  var themeCanvas = null;
  var themeCtx = null;
  var themeStars = [];
  var themeRaf = 0;
  var themeCanvasOn = false;
  var themeW = 0, themeH = 0, themeDpr = 1;
  var stage = null;
  var countEl = null;
  var countBar = null;
  var countRing = null;
  var RING_LEN = 2 * Math.PI * 46;
  var soundBtn = null;
  var canvas = null;
  var ctx = null;
  var audio = null;
  var audioStarted = false;
  var audioAttempting = false;
  var audioBlocked = false;
  var phase = '';
  var phaseClass = '';
  var lastDigit = null;
  var timer = 0;
  var raf = 0;
  var particles = [];
  var rockets = [];
  var W = 0, H = 0, dpr = 1;
  var lastSpawn = 0;
  var finished = false;

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function refreshThemeRefs() {
    if (!theme || themeRefs) return;
    themeRefs = {
      d: document.getElementById('nyHomeD'),
      h: document.getElementById('nyHomeH'),
      m: document.getElementById('nyHomeM'),
      s: document.getElementById('nyHomeS')
    };
  }

  function updateTheme() {
    refreshThemeRefs();
    if (!themeRefs || !themeRefs.d) return;
    var ms = Math.max(0, T0 - Date.now());
    var sec = Math.floor(ms / 1000);
    var vals = {
      d: Math.floor(sec / 86400),
      h: Math.floor(sec / 3600) % 24,
      m: Math.floor(sec / 60) % 60,
      s: sec % 60
    };
    Object.keys(vals).forEach(function (k) {
      var text = k === 'd' ? String(vals[k]) : pad(vals[k]);
      if (themeRefs[k] && themeRefs[k].textContent !== text) {
        themeRefs[k].textContent = text;
        themeRefs[k].classList.remove('ny-tick');
        void themeRefs[k].offsetWidth;
        themeRefs[k].classList.add('ny-tick');
      }
    });
  }

  function initThemeCanvas() {
    if (!theme || reduce) return;
    themeCanvas = document.getElementById('nyHomeCanvas');
    if (!themeCanvas || !themeCanvas.getContext) return;
    themeCtx = themeCanvas.getContext('2d');
    themeCanvasOn = true;
    theme.addEventListener('pointermove', function (e) {
      var r = theme.getBoundingClientRect();
      theme.style.setProperty('--ghost-x', (((e.clientX - r.left) / r.width) - .5) * 24 + 'px');
      theme.style.setProperty('--ghost-y', (((e.clientY - r.top) / r.height) - .5) * 16 + 'px');
    });
    function size() {
      themeW = window.innerWidth; themeH = theme.clientHeight || window.innerHeight;
      themeDpr = Math.min(window.devicePixelRatio || 1, 2);
      themeCanvas.width = Math.round(themeW * themeDpr); themeCanvas.height = Math.round(themeH * themeDpr);
      themeCtx.setTransform(themeDpr, 0, 0, themeDpr, 0, 0);
      themeStars = [];
      var n = Math.min(56, Math.max(22, Math.round(themeW * themeH / 26000)));
      for (var i = 0; i < n; i++) {
        themeStars.push({ x: Math.random() * themeW, y: Math.random() * themeH, r: .5 + Math.random() * 1.25,
          a: .15 + Math.random() * .4, tw: Math.random() * Math.PI * 2, vx: (Math.random() - .5) * .12, vy: (Math.random() - .5) * .08 });
      }
    }
    size();
    window.addEventListener('resize', size);
    var shot = null, lastShot = 0;
    function draw(now) {
      if (!themeCanvasOn) return;
      themeCtx.clearRect(0, 0, themeW, themeH);
      for (var i = 0; i < themeStars.length; i++) {
        var s = themeStars[i];
        s.x += s.vx; s.y += s.vy; s.tw += .016;
        if (s.x < -4) s.x = themeW + 4; else if (s.x > themeW + 4) s.x = -4;
        if (s.y < -4) s.y = themeH + 4; else if (s.y > themeH + 4) s.y = -4;
        themeCtx.globalAlpha = Math.max(.05, s.a + Math.sin(s.tw) * .18);
        themeCtx.fillStyle = '#6e9be6';
        themeCtx.beginPath(); themeCtx.arc(s.x, s.y, s.r, 0, Math.PI * 2); themeCtx.fill();
      }
      themeCtx.globalAlpha = 1;
      if (!shot && now - lastShot > 5000) { lastShot = now; shot = { x: themeW * .12, y: themeH * .18, life: 1 }; }
      if (shot) {
        shot.x += 5; shot.y += 2; shot.life -= .02;
        themeCtx.strokeStyle = 'rgba(55,120,229,' + Math.max(0, shot.life * .35) + ')';
        themeCtx.lineWidth = 1.2;
        themeCtx.beginPath(); themeCtx.moveTo(shot.x - 55, shot.y - 22); themeCtx.lineTo(shot.x, shot.y); themeCtx.stroke();
        if (shot.life <= 0) shot = null;
      }
      themeRaf = requestAnimationFrame(draw);
    }
    themeRaf = requestAnimationFrame(draw);
  }

  function prepareAudio() {
    try {
      audio = new Audio();
      audio.preload = 'auto';
      audio.src = CLIP;
      audio.volume = 1;
      audio.load();
      // 打开页面即开始缓存整段裁切音频
      fetch(CLIP, { cache: 'force-cache' }).catch(function () {});
      audio.addEventListener('ended', function () { if (phase === 'outro') finish(); });
    } catch (e) { audio = null; }
    // 首次点击页面时顺手解锁/预热音频
    var once = function () {
      if (!audio || Date.now() >= T10) return;
      try {
        audio.muted = true;
        var p = audio.play();
        if (p && p.then) p.then(function () {
          if (Date.now() < T10) { audio.pause(); audio.currentTime = 0; audio.muted = false; }
        }).catch(function () { audio.muted = false; });
      } catch (e) {}
      document.removeEventListener('pointerdown', once, true);
      document.removeEventListener('keydown', once, true);
    };
    document.addEventListener('pointerdown', once, true);
    document.addEventListener('keydown', once, true);
  }

  function ensureStage() {
    if (stage) return;
    if (themeCanvasOn) {
      themeCanvasOn = false;
      if (themeRaf) { cancelAnimationFrame(themeRaf); themeRaf = 0; }
      if (themeCanvas) themeCanvas.style.opacity = '0';
    }
    stage = document.createElement('div');
    stage.className = 'ny-stage';
    stage.setAttribute('role', 'dialog');
    stage.setAttribute('aria-modal', 'true');
    stage.setAttribute('aria-label', '2027 跨年倒计时');
    stage.innerHTML =
      '<canvas class="ny-canvas" id="nyCanvas" aria-hidden="true"></canvas>' +
      '<button class="ny-skip" id="nySkip" type="button">跳过</button>' +
      '<div class="ny-layer ny-count-wrap">' +
        '<div class="ny-kicker">2026 → 2027 · FINAL COUNTDOWN</div>' +
        '<div class="ny-count-visual">' +
          '<i class="ny-count-pulse"></i><i class="ny-count-pulse p2"></i>' +
          '<svg class="ny-ring-svg" viewBox="0 0 100 100" aria-hidden="true">' +
            '<circle class="ny-ring-track" cx="50" cy="50" r="46"></circle>' +
            '<circle class="ny-ring-fill" id="nyRing" cx="50" cy="50" r="46"></circle>' +
          '</svg>' +
          '<div class="ny-count-num" id="nyCount" aria-live="polite">10</div>' +
        '</div>' +
        '<div class="ny-count-caption">新年的钟声即将敲响</div>' +
        '<div class="ny-count-track"><i class="ny-count-bar" id="nyCountBar"></i></div>' +
        '<button class="ny-sound" id="nySound" type="button">点击开启跨年音乐</button>' +
      '</div>' +
      '<div class="ny-layer ny-wish-wrap">' +
        '<div class="ny-kicker">HAPPY NEW YEAR · 2027</div>' +
        '<div class="ny-wish-year">2026 → 2027</div>' +
        '<h2 class="ny-wish-title">新年快乐</h2>' +
        '<div class="ny-wish-sub ny-outro-sub">愿新的一年，仍有人和你一起把想法做出来</div>' +
        '<div class="ny-outro-note">烟花已落幕 · 2027，继续创造</div>' +
        '<div class="ny-wish-credit">《我乘着风飞过来》· 洪辰 / 宁桓宇</div>' +
      '</div>';
    document.body.appendChild(stage);
    countEl = document.getElementById('nyCount');
    countBar = document.getElementById('nyCountBar');
    countRing = document.getElementById('nyRing');
    if (countRing) {
      countRing.style.strokeDasharray = RING_LEN.toFixed(2);
      countRing.style.strokeDashoffset = '0';
    }
    soundBtn = document.getElementById('nySound');
    canvas = document.getElementById('nyCanvas');
    ctx = canvas.getContext('2d');
    document.getElementById('nySkip').addEventListener('click', skipShow);
    soundBtn.addEventListener('click', function () { audioBlocked = false; tryPlayAudio(); });
    window.addEventListener('resize', resizeCanvas);
    document.documentElement.style.overflow = 'hidden';
    requestAnimationFrame(function () { stage.classList.add('is-open'); });
  }

  function tryPlayAudio() {
    if (!audio || Date.now() >= END) return;
    var elapsed = clamp((Date.now() - T10) / 1000, 0, 59.7);
    if (elapsed >= 59.7) { if (soundBtn) soundBtn.classList.remove('is-visible'); return; }
    try { audio.currentTime = elapsed; } catch (e) {}
    if (audioBlocked) audioBlocked = false;
    audio.muted = false;
    audio.volume = 1;
    audioAttempting = true;
    var p = audio.play();
    if (p && p.then) {
      p.then(function () {
        audioStarted = true; audioAttempting = false; audioBlocked = false;
        if (soundBtn) soundBtn.classList.remove('is-visible');
      }).catch(function () {
        audioAttempting = false; audioBlocked = true;
        if (soundBtn) soundBtn.classList.add('is-visible');
      });
    } else {
      audioStarted = true; audioAttempting = false;
    }
  }

  function setPhase(next) {
    if (phase === next) return;
    phase = next;
    ensureStage();
    stage.classList.remove('is-count', 'is-fireworks', 'is-outro');
    stage.classList.add('is-' + next);
    if (next === 'count') {
      lastDigit = null;
    } else if (next === 'fireworks') {
      if (soundBtn) soundBtn.classList.remove('is-visible');
      startFireworks();
    } else if (next === 'outro') {
      if (soundBtn) soundBtn.classList.remove('is-visible');
      stopSpawning();
    }
  }

  /* ---------- 烟花 ---------- */
  var FW_COLORS = ['#69a7ff', '#9dc9ff', '#ff7fb2', '#ffcb72', '#77f0d1', '#ffffff', '#b5a0ff', '#ff9f6b'];
  var fwStart = 0;

  function resizeCanvas() {
    if (!canvas) return;
    W = window.innerWidth; H = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function spawnRocket() {
    if (!W || !H) return;
    var x = W * (0.12 + Math.random() * 0.76);
    var ty = H * (0.13 + Math.random() * 0.36);
    rockets.push({
      x: x, y: H + 8, ty: ty, px: x, py: H + 8,
      vx: (Math.random() - .5) * 0.5,
      vy: -(H * 0.012 + Math.random() * 3.2),
      color: FW_COLORS[Math.floor(Math.random() * FW_COLORS.length)]
    });
  }

  function spawnRockets(now) {
    if (Date.now() >= FW_END - 350) return;
    if (now - lastSpawn > 170) {
      lastSpawn = now;
      spawnRocket();
      if (Math.random() < .5) spawnRocket();
    }
  }

  function explode(r) {
    var count = 72 + Math.floor(Math.random() * 70);
    var color = r.color;
    var color2 = FW_COLORS[Math.floor(Math.random() * FW_COLORS.length)];
    var ringMode = Math.random() < .28;
    for (var i = 0; i < count; i++) {
      var a = Math.random() * Math.PI * 2;
      var sp = ringMode ? 3.4 + Math.random() * .9 : 1.0 + Math.random() * 4.9;
      particles.push({
        x: r.x, y: r.y, px: r.x, py: r.y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 1, decay: .007 + Math.random() * .008,
        color: Math.random() < .78 ? color : color2,
        size: .8 + Math.random() * 2.1
      });
    }
    // 中心闪光
    for (var j = 0; j < 18; j++) {
      var aa = Math.random() * Math.PI * 2;
      particles.push({ x: r.x, y: r.y, px: r.x, py: r.y, vx: Math.cos(aa) * 1.5, vy: Math.sin(aa) * 1.5, life: 1, decay: .025, color: '#ffffff', size: 2.6 });
    }
  }

  function drawFireworks() {
    if (!fwGoing) return;
    var now = performance.now();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgba(7, 16, 30, .24)';
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'lighter';

    if (phase === 'fireworks') spawnRockets(now);

    for (var i = rockets.length - 1; i >= 0; i--) {
      var r = rockets[i];
      r.px = r.x; r.py = r.y;
      r.x += r.vx; r.y += r.vy; r.vy += .075;
      ctx.strokeStyle = r.color; ctx.globalAlpha = .85; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(r.px, r.py); ctx.lineTo(r.x, r.y); ctx.stroke();
      if (r.y <= r.ty || r.vy >= -1.2) { explode(r); rockets.splice(i, 1); }
    }
    for (var k = particles.length - 1; k >= 0; k--) {
      var p = particles[k];
      p.px = p.x; p.py = p.y;
      p.x += p.vx; p.y += p.vy;
      p.vx *= .985; p.vy = p.vy * .985 + .045;
      p.life -= p.decay;
      if (p.life <= 0) { particles.splice(k, 1); continue; }
      ctx.globalAlpha = Math.max(0, p.life * .92);
      ctx.strokeStyle = p.color; ctx.lineWidth = p.size;
      ctx.beginPath(); ctx.moveTo(p.px, p.py); ctx.lineTo(p.x, p.y); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    fwRaf = requestAnimationFrame(drawFireworks);
  }

  var fwGoing = false;
  var fwRaf = 0;

  function startFireworks() {
    if (fwGoing) return;
    ensureStage();
    resizeCanvas();
    ctx.clearRect(0, 0, W, H);
    fwGoing = true;
    lastSpawn = 0;
    // 新年第一发：画面正中的大礼花
    if (!reduce) {
      for (var i = 0; i < 4; i++) {
        rockets.push({ x: W * (.35 + i * .15), y: H * .58, ty: H * .20, px: W * .5, py: H, vx: 0, vy: -2.6, color: FW_COLORS[i] });
      }
      fwRaf = requestAnimationFrame(drawFireworks);
    }
  }

  function stopSpawning() {
    // 不再产生新火箭；已有粒子自然落下，画布同时淡出
    fwGoing = false;
    if (fwRaf) { cancelAnimationFrame(fwRaf); fwRaf = 0; }
  }

  function skipShow() {
    try { sessionStorage.setItem('ny2027_skipped', '1'); } catch (e) {}
    finish();
  }

  function finish() {
    if (finished) return;
    finished = true;
    if (timer) { clearInterval(timer); timer = 0; }
    stopSpawning();
    if (audio) { try { audio.pause(); audio.currentTime = 0; } catch (e) {} }
    if (theme) theme.style.display = 'none';
    if (navItem) navItem.style.display = 'none';
    if (stage) {
      stage.classList.remove('is-open');
      setTimeout(function () {
        if (stage && stage.parentNode) stage.parentNode.removeChild(stage);
        stage = null; canvas = null; ctx = null;
      }, 500);
    }
    document.documentElement.style.overflow = '';
    document.removeEventListener('keydown', onKey);
  }

  function onKey(e) { if (e.key === 'Escape' && stage && stage.classList.contains('is-open')) skipShow(); }

  function tick() {
    if (finished) return;
    var t = Date.now();
    if (t >= END) { finish(); return; }
    if (t < T10) {
      updateTheme();
      return;
    }
    if (t < T0) {
      setPhase('count');
      if (!audioStarted && !audioAttempting && !audioBlocked) tryPlayAudio();
      var remaining = Math.max(0, T0 - t);
      var digit = Math.max(1, Math.ceil(remaining / 1000));
      if (digit !== lastDigit && countEl) {
        lastDigit = digit;
        countEl.textContent = digit;
        countEl.classList.remove('ny-pop');
        void countEl.offsetWidth;
        countEl.classList.add('ny-pop');
      }
      if (countBar) countBar.style.width = (remaining / 10000 * 100).toFixed(2) + '%';
      if (countRing) countRing.style.strokeDashoffset = (RING_LEN * (1 - remaining / 10000)).toFixed(2);
      return;
    }
    if (t < FW_END) {
      setPhase('fireworks');
      if (!audioStarted && !audioAttempting && !audioBlocked) tryPlayAudio();
      return;
    }
    setPhase('outro');
    if (!audioStarted && !audioAttempting && !audioBlocked) tryPlayAudio();
  }

  function start() {
    prepareAudio();
    initThemeCanvas();
    updateTheme();
    document.addEventListener('keydown', onKey);
    timer = setInterval(tick, 100);
    tick();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
