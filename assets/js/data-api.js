/**
 * 数据源统一入口
 * 页面不再直连 GitHub Issues；地图库、成员库、动态库全部读取工作室服务器。
 * 网站部署在 GitHub Pages 时，API_BASE 由 config.js 指向服务器公网地址。
 */
(function () {
  'use strict';
  var base = (window.ACNS_CONFIG && window.ACNS_CONFIG.API_BASE) || '';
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
})();
