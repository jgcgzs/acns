/* ==========================================================================
   极光创设计系统 · 全站动效层
   滚动入场、页面切换、按钮涟漪、玻璃卡片指针光效、顶部阅读进度
   ========================================================================== */
(function () {
  'use strict';
  var html = document.documentElement;
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  ready(function () {
    html.classList.add('ds-motion-ready');

    var progress = document.createElement('div');
    progress.id = 'dsScrollProgress';
    document.body.appendChild(progress);

    function updateProgress() {
      var max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      progress.style.width = Math.max(0, Math.min(100, (window.scrollY / max) * 100)) + '%';
    }
    var progressRaf = 0;
    function scheduleProgress() {
      if (progressRaf) return;
      progressRaf = requestAnimationFrame(function () { progressRaf = 0; updateProgress(); });
    }
    window.addEventListener('scroll', scheduleProgress, { passive: true });
    window.addEventListener('resize', scheduleProgress);
    updateProgress();

    var selectors = [
      '.hero-content', '.section-title', '.notice-card', '.map-card', '.blog-card',
      '.member-card', '.download-card', '.join-card', '.channel-card', '.contact-card',
      '.timeline-item', '.page-header', '.page-header .container', '.blog-toolbar',
      '.filter-section', '.filter-bar', '.preview-card', '.post-main', '.post-toc',
      '.post-header', '.post-engagement', '.ct-hero', '.ct-card', '.ct-login',
      '.ct-tabs', '.review-top', '.stats .stat', '.tabs', '.toolbar', '.card',
      '.login-panel', '.empty', '.search-results', '.acns-card',
      '.download-grid > *', '.join-grid > *', '.contact-grid > *'
    ];
    var selector = selectors.join(',');
    var exclude = '.acns-modal,.modal,#acnsAiPanel,#acnsAiBody,#detailOverlay,#editModal,#toast,.acns-ai-head,.navbar';

    function isExcluded(el) {
      return el.closest && el.closest(exclude);
    }

    function attachGlow(el) {
      if (!el || el.querySelector(':scope > .ds-glow-layer')) return;
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return;
      try {
        var layer = document.createElement('span');
        layer.className = 'ds-glow-layer';
        layer.setAttribute('aria-hidden', 'true');
        el.appendChild(layer);
        el.classList.add('ds-glow');
        el.addEventListener('pointermove', function (e) {
          var r = el.getBoundingClientRect();
          el.style.setProperty('--ds-mx', (e.clientX - r.left) + 'px');
          el.style.setProperty('--ds-my', (e.clientY - r.top) + 'px');
        });
      } catch (e) { /* ignore */ }
    }

    var prepared = new WeakSet();
    var io = null;
    if (!reduce && 'IntersectionObserver' in window) {
      io = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('ds-revealed');
            io.unobserve(entry.target);
          }
        });
      }, { rootMargin: '0px 0px -5% 0px', threshold: 0.06 });
    }

    function prepare(el) {
      if (!el || el.nodeType !== 1 || prepared.has(el) || isExcluded(el) || !el.matches(selector)) return;
      prepared.add(el);
      if (reduce || !io) {
        el.classList.add('ds-revealed');
      } else {
        el.classList.add('ds-reveal');
        io.observe(el);
      }
      // 扁平设计系统：不再添加液态玻璃追光层
    }

    function scan(root) {
      if (!root || root.nodeType !== 1) return;
      if (root.matches && root.matches(selector)) prepare(root);
      if (root.querySelectorAll) root.querySelectorAll(selector).forEach(prepare);
    }

    scan(document.body);

    if ('MutationObserver' in window) {
      var mo = new MutationObserver(function (mutations) {
        for (var i = 0; i < mutations.length; i++) {
          var added = mutations[i].addedNodes;
          for (var j = 0; j < added.length; j++) {
            var node = added[j];
            if (node.nodeType === 1 && !node.classList.contains('ds-glow-layer') && !node.classList.contains('ds-ripple')) scan(node);
          }
        }
      });
      mo.observe(document.body, { childList: true, subtree: true });
    }

    // 防止极端情况下内容一直等待入场动画
    setTimeout(function () {
      document.querySelectorAll('.ds-reveal:not(.ds-revealed)').forEach(function (el) {
        var r = el.getBoundingClientRect();
        if (r.bottom > 0 && r.top < window.innerHeight) el.classList.add('ds-revealed');
      });
    }, 2400);

    // 点击按钮产生液态涟漪（固定在视口层，不影响下拉和布局）
    document.addEventListener('pointerdown', function (e) {
      if (reduce) return;
      var el = e.target && e.target.closest ? e.target.closest('button,.btn,.acns-btn,.ct-btn,.filter-btn,.filter-item,.search-btn,.page-btn') : null;
      if (!el || el.disabled) return;
      var r = el.getBoundingClientRect();
      var size = Math.max(r.width, r.height) * 1.75;
      var dot = document.createElement('span');
      dot.className = 'ds-ripple';
      dot.style.left = (e.clientX - size / 2) + 'px';
      dot.style.top = (e.clientY - size / 2) + 'px';
      dot.style.width = size + 'px';
      dot.style.height = size + 'px';
      document.body.appendChild(dot);
      setTimeout(function () { if (dot.parentNode) dot.parentNode.removeChild(dot); }, 700);
    }, { passive: true });

    // 内部链接切换时的轻量页面转场
    document.addEventListener('click', function (e) {
      if (reduce || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      if (a.target === '_blank' || a.hasAttribute('download')) return;
      var hrefAttr = a.getAttribute('href') || '';
      if (!hrefAttr || hrefAttr.charAt(0) === '#' || /^javascript:/i.test(hrefAttr)) return;
      var url;
      try { url = new URL(a.href, location.href); } catch (err) { return; }
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      e.preventDefault();
      html.classList.add('ds-leaving');
      setTimeout(function () { location.href = url.href; }, 220);
    });

    window.addEventListener('pageshow', function () { html.classList.remove('ds-leaving'); updateProgress(); });
  });
})();
