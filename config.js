/* 极光创工作室 · 国家公祭日版
 * 网站代码托管在 GitHub Pages；地图库、成员库、动态库与登录/审核数据在这台服务器。
 * API_BASE 只在非本机访问时启用，页面里不显示服务器地址。
 *
 * 2026-12-13 23:59 之后自动退出公祭日版，恢复原版界面；
 * 登录、投稿、成员绑定、管理后台机制保持不变。
 */
(function () {
  var localHosts = /^(localhost|127\.0\.0\.1|192\.168\.0\.108)$/;
  var server = 'https://digital-careers-penguin-disposition.trycloudflare.com';
  var memorialEnd = new Date('2026-12-13T23:59:00+08:00').getTime();
  var forceNormal = /[?&]normal=1/.test(location.search);
  window.ACNS_CONFIG = {
    API_BASE: localHosts.test(location.hostname) ? '' : server,
    MEMORIAL: !forceNormal && Date.now() < memorialEnd,
    MEMORIAL_END: memorialEnd
  };
})();
