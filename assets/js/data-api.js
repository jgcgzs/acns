/**
 * 统一数据源 + 网络容错
 * - 页面不再直连 GitHub Issues
 * - API 请求统一超时、GET 自动重试
 * - 429 / 5xx / 网络失败统一提示“服务器繁忙，请稍后重试”
 */
(function () {
  'use strict';
  var base = (window.ACNS_CONFIG && (window.ACNS_CONFIG.DATA_BASE !== undefined ? window.ACNS_CONFIG.DATA_BASE : window.ACNS_CONFIG.API_BASE)) || '';
  base = String(base).replace(/\/+$/, '');
  window.ACNS_DATA = {
    apiBase: base,
    issuesUrl: function (type) {
      return base + '/api/issues/' + encodeURIComponent(type);
    },
    issueUrl: function (type, number) {
      return base + '/api/issues/' + encodeURIComponent(type) + '/' + encodeURIComponent(number);
    }
  };

  if (window.__acnsFetchWrapped) return;
  window.__acnsFetchWrapped = true;

  var nativeFetch = window.fetch.bind(window);
  var TIMEOUT = 25000;
  var busyShownAt = 0;

  function isApi(input) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    return String(url).indexOf('/api/') !== -1;
  }

  function methodOf(init) {
    return String((init && init.method) || 'GET').toUpperCase();
  }

  function showBusy() {
    var now = Date.now();
    if (now - busyShownAt < 4000) return;
    busyShownAt = now;
    var el = document.getElementById('acnsNetToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'acnsNetToast';
      el.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%) translateY(12px);z-index:100005;background:#17171a;color:#ece8df;border:1px solid #5c513c;padding:10px 18px;font-size:12px;letter-spacing:.06em;border-radius:4px;opacity:0;transition:.3s;pointer-events:none;max-width:90vw;text-align:center;';
      document.body.appendChild(el);
    }
    el.textContent = '服务器繁忙，请稍后重试';
    el.style.opacity = '1';
    el.style.transform = 'translateX(-50%) translateY(0)';
    clearTimeout(el._t);
    el._t = setTimeout(function () {
      el.style.opacity = '0';
      el.style.transform = 'translateX(-50%) translateY(12px)';
    }, 3200);
    try { window.dispatchEvent(new CustomEvent('acns:busy')); } catch (e) { /* ignore */ }
  }

  function delay(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  function busyStatus(status) {
    return status === 429 || status === 502 || status === 503 || status === 504 || status === 500;
  }

  function request(input, init, attempt) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, TIMEOUT);
    var api = isApi(input);
    var method = methodOf(init);
    var retryable = api && (method === 'GET' || method === 'HEAD');
    var opts = Object.assign({}, init || {});
    if (api) {
      try {
        var headers = new Headers(opts.headers || {});
        if (!headers.has('X-Client-Mode')) headers.set('X-Client-Mode', 'native');
        opts.headers = headers;
      } catch (e) { /* ignore */ }
    }
    opts.signal = controller.signal;
    return nativeFetch(input, opts)
      .then(function (res) {
        clearTimeout(timer);
        if (api && busyStatus(res.status)) {
          if (retryable && attempt < 2) {
            return delay(700 * (attempt + 1)).then(function () { return request(input, init, attempt + 1); });
          }
          showBusy();
        }
        return res;
      })
      .catch(function (err) {
        clearTimeout(timer);
        if (!api) throw err;
        if (retryable && attempt < 2) {
          return delay(700 * (attempt + 1)).then(function () { return request(input, init, attempt + 1); });
        }
        showBusy();
        var e = new Error('服务器繁忙，请稍后重试');
        e.busy = true;
        e.cause = err;
        throw e;
      });
  }

  window.fetch = function (input, init) {
    return request(input, init, 0);
  };
})();
