/* 全站维护页 · 2026-12-24 19:00 — 2026-12-25 00:00（北京时间）自动切换 */
(function () {
  'use strict';
  var cfg = window.ACNS_CONFIG || {};
  var start = Date.parse(cfg.MAINTENANCE_START || '2026-12-24T18:50:00+08:00');
  var end = Date.parse(cfg.MAINTENANCE_END || '2026-12-25T00:00:00+08:00');
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return;
  var active = false;
  var timer = null;

  function now() { return Date.now(); }
  function inWindow() { var t = now(); return t >= start && t < end; }
  function pad(n) { return String(n).padStart(2, '0'); }
  function remainText() {
    var ms = Math.max(0, end - now());
    var sec = Math.floor(ms / 1000);
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    return pad(h) + ':' + pad(m) + ':' + pad(s);
  }

  var css = [
    'html.acns-maintenance body { padding:0!important; margin:0!important; overflow:auto!important; background:#130b0d!important; }',
    'html.acns-maintenance body > *:not(#acnsMaintenancePage) { display:none!important; }',
    '#acnsMaintenancePage { display:flex!important; position:relative; min-height:100vh; width:100%; margin:0; padding:28px; box-sizing:border-box; align-items:center; justify-content:center; overflow:hidden; color:#fff6e5; font-family:-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",Arial,sans-serif; background:radial-gradient(circle at 82% 12%,rgba(221,177,93,.2),transparent 34%),radial-gradient(circle at 8% 88%,rgba(173,31,49,.28),transparent 40%),linear-gradient(135deg,#1c0a0e 0%,#320e17 45%,#1a0c12 100%); }',
    '#acnsMaintenancePage * { box-sizing:border-box; }',
    '#acnsMaintenancePage::before { content:""; position:absolute; inset:0; pointer-events:none; background-image:radial-gradient(circle,rgba(255,223,157,.45) 0 1px,transparent 1.8px),radial-gradient(circle,rgba(255,223,157,.25) 0 1px,transparent 1.6px); background-size:137px 127px,223px 191px; background-position:20px 30px,80px 70px; opacity:.45; }',
    '#acnsMaintenancePage::after { content:"✦"; position:absolute; right:-26px; bottom:-100px; font-size:340px; line-height:1; color:rgba(255,224,160,.06); pointer-events:none; }',
    '#acnsMaintenancePage .maint-card { position:relative; z-index:1; width:min(650px,100%); padding:44px 42px 38px; border:1px solid rgba(224,184,105,.36); border-radius:22px; background:rgba(27,10,14,.55); box-shadow:0 28px 80px rgba(0,0,0,.3); backdrop-filter:blur(5px); text-align:center; }',
    '#acnsMaintenancePage .maint-brand { font-size:12px; letter-spacing:.34em; color:#dcb96f; margin-bottom:20px; }',
    '#acnsMaintenancePage .maint-sign { width:58px; height:58px; margin:0 auto 18px; border-radius:50%; border:1px solid rgba(227,192,122,.65); display:flex; align-items:center; justify-content:center; color:#f0cf8b; font-size:26px; background:rgba(154,27,45,.25); }',
    '#acnsMaintenancePage h1 { margin:0 0 10px; font-family:"Songti SC","STSong","Noto Serif SC",serif; font-size:clamp(30px,6vw,46px); line-height:1.3; letter-spacing:.1em; color:#fff1d4; font-weight:700; }',
    '#acnsMaintenancePage .maint-en { font-family:"JetBrains Mono",Consolas,monospace; font-size:11px; letter-spacing:.24em; color:#d8ad62; text-transform:uppercase; }',
    '#acnsMaintenancePage .maint-desc { margin:22px auto 0; max-width:500px; font-size:14px; line-height:1.95; color:#d9c3ad; }',
    '#acnsMaintenancePage .maint-time { display:flex; justify-content:center; gap:0; margin:24px auto 0; max-width:500px; border:1px solid rgba(229,192,119,.25); border-radius:13px; overflow:hidden; background:rgba(20,6,9,.32); }',
    '#acnsMaintenancePage .maint-time div { flex:1; padding:10px 12px; }',
    '#acnsMaintenancePage .maint-time div + div { border-left:1px solid rgba(229,192,119,.22); }',
    '#acnsMaintenancePage .maint-time span { display:block; font-size:10px; letter-spacing:.18em; color:#bca089; margin-bottom:3px; }',
    '#acnsMaintenancePage .maint-time b { font-family:"JetBrains Mono",Consolas,monospace; font-size:16px; color:#f2d28f; font-weight:600; }',
    '#acnsMaintenancePage .maint-count { margin-top:20px; font-size:12px; color:#cdb49c; }',
    '#acnsMaintenancePage .maint-count b { display:inline-block; min-width:108px; margin-left:8px; padding:4px 12px; border-radius:999px; background:rgba(222,178,92,.15); color:#f7dc9c; font-family:"JetBrains Mono",Consolas,monospace; font-size:16px; letter-spacing:.06em; }',
    '#acnsMaintenancePage .maint-foot { margin-top:26px; padding-top:16px; border-top:1px solid rgba(227,190,119,.18); font-size:11px; line-height:1.9; color:#aa8e7c; }',
    '@media (max-width:520px) { #acnsMaintenancePage { padding:16px; } #acnsMaintenancePage .maint-card { padding:32px 20px 28px; border-radius:18px; } #acnsMaintenancePage .maint-time { display:block; } #acnsMaintenancePage .maint-time div + div { border-left:0; border-top:1px solid rgba(229,192,119,.22); } }'
  ].join('\n');

  function ensureStyle() {
    if (document.getElementById('acnsMaintenanceStyle')) return;
    var style = document.createElement('style');
    style.id = 'acnsMaintenanceStyle';
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  }

  function maintenanceHtml() {
    return [
      '<div id="acnsMaintenancePage" role="main">',
      '<div class="maint-card">',
      '<div class="maint-brand">极光创工作室 · ACNS</div>',
      '<div class="maint-sign" aria-hidden="true">✧</div>',
      '<h1>网站维护中</h1>',
      '<div class="maint-en">Under Maintenance</div>',
      '<p class="maint-desc">我们正在对服务器进行维护，维护期间网站暂时无法访问。<br>感谢你的耐心等待，给你带来不便，敬请谅解。</p>',
      '<div class="maint-time">',
      '<div><span>维护开始</span><b>12.24 19:00</b></div>',
      '<div><span>预计恢复</span><b>12.25 00:00</b></div>',
      '</div>',
      '<div class="maint-count">距离恢复还有 <b id="acnsMaintCount">--:--:--</b></div>',
      '<div class="maint-foot">维护结束后页面会自动恢复，无需刷新。<br>维护期间带来的不便，我们深表歉意。</div>',
      '</div></div>'
    ].join('');
  }

  function tick() {
    var el = document.getElementById('acnsMaintCount');
    if (el) el.textContent = remainText();
    if (active) document.title = '网站维护中 · 极光创工作室';
    if (now() >= end) {
      if (active) { try { location.reload(); } catch (e) {} }
      return;
    }
    if (inWindow() && !active) showMaintenance();
  }

  function showMaintenance() {
    if (active) return;
    active = true;
    ensureStyle();
    document.documentElement.classList.add('acns-maintenance');
    if (document.body && !document.getElementById('acnsMaintenancePage')) {
      document.body.innerHTML = maintenanceHtml();
      document.title = '网站维护中 · 极光创工作室';
    }
    setTimeout(function () { if (active) document.title = '网站维护中 · 极光创工作室'; }, 400);
    tick();
    if (!timer) timer = setInterval(tick, 1000);
  }

  ensureStyle();
  if (inWindow()) {
    document.documentElement.classList.add('acns-maintenance');
    timer = setInterval(tick, 1000);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () {
      if (!document.getElementById('acnsMaintenancePage')) {
        document.body.innerHTML = maintenanceHtml();
        document.title = '网站维护中 · 极光创工作室';
      }
      tick();
    });
    else { document.body.innerHTML = maintenanceHtml(); document.title = '网站维护中 · 极光创工作室'; tick(); }
  } else {
    var wait = start - now();
    if (wait > 0) {
      setTimeout(function () { if (inWindow()) showMaintenance(); }, Math.min(wait + 1000, 2147000000));
    }
    // 页面长时间打开时，也由定时器兜底切换到维护页
    timer = setInterval(tick, 15000);
  }
})();
