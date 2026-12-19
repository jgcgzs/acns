/* 极光创工作室官网
 * 共享接口按《星创学社服务器接口与 AI 接入说明》接入 api.stsge.cn。
 * 极光创自己的成员/地图/审核数据仍在原数据服务器，地址只在这里配置。
 */
(function () {
  var localHosts = /^(localhost|127\.0\.0\.1|192\.168\.0\.108)$/;
  var official = 'https://api.stsge.cn';
  var dataServer = 'https://piece-hosts-ministry-closing.trycloudflare.com';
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
    TOKEN_KEY: 'xc_token'
  };
})();
