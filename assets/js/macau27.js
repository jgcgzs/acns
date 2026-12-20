/* 澳门回归祖国 27 周年主题 · 滚动入场 + 到期自动恢复官网原版 */
(function () {
  'use strict';
  var config = window.ACNS_CONFIG || {};
  var endAt = Date.parse(config.MACAU_THEME_END || '2026-12-23T16:01:00+08:00');
  function expired() { return Number.isFinite(endAt) && Date.now() >= endAt; }
  function revertTheme() {
    document.documentElement.classList.add('macau-expired');
    if (document.body) document.body.classList.remove('macau-theme');
    ['macau27', 'macau-facts', 'macau-timeline'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.remove();
    });
    document.querySelectorAll('.macau-ribbon,.macau-blessing,.macau-studio-bridge').forEach(function (el) { el.remove(); });
    document.querySelectorAll('link[href*="macau27.css"]').forEach(function (el) { el.disabled = true; el.remove(); });
    document.querySelectorAll('.nav-links a[href="#macau27"]').forEach(function (a) {
      var li = a.parentNode;
      if (li && li.parentNode) li.parentNode.removeChild(li);
    });
    document.title = '极光创工作室';
  }
  function init() {
    if (expired()) { revertTheme(); return; }
    // 页面保持打开时，到点后重新加载为官网原版
    if (Number.isFinite(endAt)) {
      var wait = endAt - Date.now();
      if (wait > 0 && wait < 7 * 24 * 60 * 60 * 1000) {
        setTimeout(function () { location.reload(); }, wait + 1500);
      }
    }
    var nodes = document.querySelectorAll('.macau-reveal');
    if (!nodes.length) return;
    if (!('IntersectionObserver' in window)) {
      nodes.forEach(function (n) { n.classList.add('is-in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-in');
          io.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    nodes.forEach(function (n) { io.observe(n); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
