/* 极光创工作室官网
 * 网站代码托管在 GitHub Pages；地图库、成员库、动态库与登录/审核数据在这台服务器。
 * API_BASE 只在非本机访问时启用，页面里不显示服务器地址。
 */
(function () {
  var localHosts = /^(localhost|127\.0\.0\.1|192\.168\.0\.108)$/;
  var server = 'https://d9a80e3286743ee4-118-251-53-78.serveousercontent.com';
  window.ACNS_CONFIG = {
    API_BASE: localHosts.test(location.hostname) ? '' : server
  };
})();
