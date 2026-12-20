/* 极光创工作室官网
 * 共享接口按《星创学社服务器接口与 AI 接入说明》接入 api.stsge.cn。
 * 极光创自己的成员/地图/审核数据已迁到同一官方服务器的 /acns 数据路由。
 */
(function () {
  var localHosts = /^(localhost|127\.0\.0\.1|192\.168\.0\.108)$/;
  var official = 'https://api.stsge.cn';
  var dataServer = official + '/api/acns';
  window.XC_CONFIG = Object.freeze({
    API_BASE: official,
    API_VERSION: 'v1',
    CLIENT_NAME: 'xingchuang-web',
    CLIENT_MODE: 'native'
  });
  window.ACNS_CONFIG = {
    API_BASE: official,
    DATA_BASE: localHosts.test(location.hostname) ? '' : dataServer,
    CLIENT_MODE: 'native',
    TOKEN_KEY: 'xc_token',
    // 澳门回归 27 周年主题到期时间：三天后自动恢复官网原版样式
    MACAU_THEME_END: '2026-12-23T16:01:00+08:00'
  };
})();
