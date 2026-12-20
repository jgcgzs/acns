/**
 * 极光创工作室 · 国家公祭日版
 * 全站公共层：公祭条、登录、成员绑定、投稿、在线公祭、作品动态
 */
(function () {
  'use strict';

  var script = document.currentScript;
  var ROOT = script ? new URL('../../', script.src) : new URL('/', location.href);
  var OFFICIAL_BASE = (window.XC_CONFIG && window.XC_CONFIG.API_BASE) || (window.ACNS_CONFIG && window.ACNS_CONFIG.API_BASE) || 'https://api.stsge.cn';
  var DATA_BASE = (window.ACNS_CONFIG && window.ACNS_CONFIG.DATA_BASE !== undefined) ? window.ACNS_CONFIG.DATA_BASE : '';
  var MEMORIAL = false;
  var TOKEN_KEY = 'xc_token';
  var state = {
    token: localStorage.getItem('xc_token') || localStorage.getItem('acns_token') || '',
    me: null, modal: null, loginStep: 1, email: '', memberName: '', cooldown: 0, timer: null
  };

  function request(base, path, options) {
    options = options || {};
    var headers = Object.assign({ 'Accept': 'application/json', 'X-Client-Mode': 'native' }, options.headers || {});
    if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    if (state.token) headers['Authorization'] = 'Bearer ' + state.token;
    var url = (base || '') + path;
    return fetch(url, Object.assign({ credentials: 'same-origin' }, options, { headers: headers })).then(function (res) {
      return res.text().then(function (text) {
        var data = {};
        try { data = text ? JSON.parse(text) : {}; } catch (e) { data = { error: text || '服务返回异常' }; }
        if (!res.ok) {
          var busy = res.status === 429 || res.status >= 500;
          var msg = data && data.error && data.error.message ? data.error.message : data.error;
          var err = new Error(busy ? '服务器繁忙，请稍后重试' : (msg || ('请求失败（' + res.status + '）')));
          err.status = res.status;
          err.busy = busy;
          err.data = data;
          throw err;
        }
        return data;
      });
    });
  }

  function api(path, options) { return request(DATA_BASE, path, options); }
  function officialApi(path, options) { return request(OFFICIAL_BASE, path, options); }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmtDate(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    return d.getFullYear() + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.' + String(d.getDate()).padStart(2, '0');
  }

  function avatarUrl(member) {
    var a = member && member.avatar ? String(member.avatar).trim() : '';
    if (/^\d{5,11}$/.test(a)) return 'https://q2.qlogo.cn/headimg_dl?dst_uin=' + a + '&spec=640';
    if (/qlogo/.test(a)) {
      var m = a.match(/[?&](?:dst_uin|nk)=(\d+)/);
      if (m) return 'https://q2.qlogo.cn/headimg_dl?dst_uin=' + m[1] + '&spec=640';
    }
    return /^https?:\/\//.test(a) ? a : '';
  }

  function toast(text, ok) {
    var el = document.getElementById('acnsToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'acnsToast';
      el.className = 'acns-toast';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.style.borderColor = ok ? '#4a5342' : '#5c3a36';
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  function openModal(id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.classList.add('open');
    document.body.style.overflow = 'hidden';
    state.modal = el;
  }

  function closeModal() {
    if (state.modal) state.modal.classList.remove('open');
    state.modal = null;
    document.body.style.overflow = '';
  }

  /* ------------------------------------------------------------------ */
  /* 顶部公祭条 + 导航登录按钮                                            */
  /* ------------------------------------------------------------------ */
  function mountChrome() {
    if (MEMORIAL && !document.querySelector('.acns-ribbon')) {
      var ribbon = document.createElement('div');
      ribbon.className = 'acns-ribbon';
      ribbon.innerHTML = '<span>南京大屠杀死难者国家公祭日</span><span class="dot"></span><b>1937.12.13</b><span class="en">NATIONAL MEMORIAL DAY</span><span class="dot"></span><span>铭记历史 · 珍爱和平</span>';
      var nav = document.querySelector('header.navbar');
      if (nav && nav.parentNode) nav.parentNode.insertBefore(ribbon, nav);
      else document.body.insertBefore(ribbon, document.body.firstChild);
    }

    var navLinks = document.getElementById('navLinks');
    if (navLinks && !navLinks.querySelector('.acns-nav-item')) {
      var li = document.createElement('li');
      li.className = 'acns-nav-item';
      li.innerHTML = '<button type="button" class="acns-nav-login" id="acnsNavLogin"><i class="fas fa-user"></i><span class="txt">登录</span></button>';
      navLinks.appendChild(li);
      li.querySelector('button').addEventListener('click', function () {
        if (state.me) openAccount(); else openLogin();
      });
    }

    if (MEMORIAL && !document.getElementById('acnsMemorialFoot')) {
      var foot = document.createElement('div');
      foot.id = 'acnsMemorialFoot';
      foot.className = 'acns-memorial-foot';
      foot.innerHTML = '<div>1937.12.13 — 2026.12.13</div><div><b>铭记历史　缅怀先烈　珍爱和平　开创未来</b></div><div>极光创工作室 · 国家公祭日版</div><div class="acns-foot-links"><a href="https://jgcgzs.github.io/acns/review/">审核站</a></div>';
      document.body.appendChild(foot);
    }

    renderNavState();
  }

  function renderNavState() {
    var btn = document.getElementById('acnsNavLogin');
    if (!btn) return;
    if (state.me) {
      var member = state.me.member;
      var user = state.me.user || {};
      var pf = user.profile || {};
      var av = pf.avatar || (member ? avatarUrl(member) : (user.qq ? 'https://q2.qlogo.cn/headimg_dl?dst_uin=' + user.qq + '&spec=640' : ''));
      var name = pf.name || (member ? member.name : (user.name || '用户'));
      btn.innerHTML = (av ? '<img src="' + esc(av) + '" alt="">' : '<i class="fas fa-user"></i>') + '<span class="txt">' + esc(name) + '</span>';
      btn.title = '我的账号';
    } else {
      btn.innerHTML = '<i class="fas fa-user"></i><span class="txt">登录</span>';
      btn.title = '登录';
    }
    var publish = document.getElementById('acnsNavPublish');
    var navLinks = document.getElementById('navLinks');
    if (state.me) {
      if (!publish && navLinks) {
        var li = document.createElement('li');
        li.className = 'acns-nav-item';
        li.innerHTML = '<button type="button" class="acns-nav-publish" id="acnsNavPublish"><i class="fas fa-feather-alt"></i><span class="txt">发布</span></button>';
        navLinks.appendChild(li);
        document.getElementById('acnsNavPublish').addEventListener('click', openComposer);
      }
    } else if (publish && publish.parentNode) {
      publish.parentNode.parentNode.removeChild(publish.parentNode);
    }
  }

  /* ------------------------------------------------------------------ */
  /* 登录弹窗                                                            */
  /* ------------------------------------------------------------------ */
  function buildModals() {
    if (document.getElementById('acnsLoginModal')) return;
    var wrap = document.createElement('div');
    wrap.innerHTML = [
      '<div class="acns-modal" id="acnsLoginModal" role="dialog" aria-modal="true">',
      '  <div class="panel">',
      '    <button class="x" data-close>&times;</button>',
      '    <div class="kicker">账号登录</div>',
      '    <h3>登录</h3>',
      '    <div class="sub">使用邮箱验证码登录。</div>',
      '    <div class="acns-steps"><span class="on"></span><span></span></div>',
      '    <div id="acnsLoginStep1">',
      '      <div class="acns-field"><label>邮箱</label><input id="acnsEmail" type="email" inputmode="email" placeholder="name@example.com" autocomplete="username"></div>',
      '      <button class="acns-btn" id="acnsSendCode">获取验证码</button>',
      '      <div class="acns-msg" id="acnsLoginMsg1"></div>',
      '      <div class="hint" style="font-size:11px;color:#6f6b63;line-height:1.8;margin-top:14px;">支持任何邮箱。成员可自动匹配或由管理员绑定；未绑定的邮箱会登录为普通用户。</div>',
      '    </div>',
      '    <div id="acnsLoginStep2" style="display:none">',
      '      <div class="acns-field"><label>6 位验证码</label><div class="acns-code-row"><input id="acnsCode" type="text" inputmode="numeric" maxlength="6" placeholder="000000" autocomplete="one-time-code"><button class="acns-btn ghost" id="acnsResend" disabled>重新发送</button></div></div>',
      '      <div class="hint" id="acnsEmailHint" style="font-size:11px;color:#6f6b63;line-height:1.8;margin-bottom:14px;"></div>',
      '      <button class="acns-btn" id="acnsVerify">验证并登录</button>',
      '      <div class="acns-msg" id="acnsLoginMsg2"></div>',
      '    </div>',
      '  </div>',
      '</div>',
      '<div class="acns-modal wide" id="acnsAccountModal" role="dialog" aria-modal="true">',
      '  <div class="panel"><button class="x" data-close>&times;</button><div id="acnsAccountBody">加载中...</div></div>',
      '</div>',
      '<div class="acns-modal wide" id="acnsComposerModal" role="dialog" aria-modal="true">',
      '  <div class="panel">',
      '    <button class="x" data-close>&times;</button>',
      '    <div class="kicker">发布内容</div>',
      '    <h3>发布内容</h3>',
      '    <div class="sub">提交后进入审核队列，审核通过后展示。</div>',
      '    <div class="acns-tabs"><button type="button" class="on" data-kind="dynamic">动态</button><button type="button" data-kind="work">作品</button><button type="button" data-kind="map">地图</button></div>',
      '    <div class="acns-field"><label>标题</label><input id="acnsPostTitle" maxlength="80" placeholder="例如：我的作品标题"></div>',
      '    <div class="acns-field"><label>分类</label><select id="acnsPostCategory"><option>工作室动态</option><option>地图开发</option><option>建筑教程</option><option>玩法设计</option><option>成员访谈</option><option>活动记录</option></select></div>',
      '    <div id="acnsMapFields" style="display:none"><div class="acns-field"><label>平台</label><select id="acnsMapPlatform"><option>迷你世界</option><option>Minecraft</option><option>双修</option></select></div><div class="acns-field"><label>类型</label><select id="acnsMapType"><option>地图</option><option>模型 / 模组</option></select></div><div class="acns-field"><label>状态</label><select id="acnsMapStatus"><option>策划中</option><option>制作中</option><option>更新中</option><option>待发布</option><option>测试中</option><option>已完结</option><option>精选</option></select></div><div class="acns-field"><label>标签（逗号分隔）</label><input id="acnsMapTags" placeholder="建筑，城市，交通"></div></div>',
      '    <div class="acns-field"><label>封面（可选）</label><input id="acnsPostCover" placeholder="https:// 图片地址，或点击下方上传"><label class="acns-file" for="acnsPostFile">点击上传图片（≤3MB）</label><input id="acnsPostFile" type="file" accept="image/*" hidden></div>',
      '    <div class="acns-field"><label>正文</label><textarea id="acnsPostContent" maxlength="5000" placeholder="写下你的作品说明或创作记录……"></textarea></div>',
      '    <div class="acns-field" id="acnsLinkField" style="display:none"><label>作品链接（可选）</label><input id="acnsPostLink" placeholder="https://"></div>',
      '    <button class="acns-btn" id="acnsSubmitPost">提交审核</button>',
      '    <div class="acns-msg" id="acnsPostMsg"></div>',
      '  </div>',
      '</div>'
    ].join('');
    while (wrap.firstChild) document.body.appendChild(wrap.firstChild);

    document.querySelectorAll('.acns-modal .x, .acns-modal [data-close]').forEach(function (el) {
      el.addEventListener('click', closeModal);
    });
    document.querySelectorAll('.acns-modal').forEach(function (m) {
      m.addEventListener('click', function (e) { if (e.target === m) closeModal(); });
    });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModal(); });

    document.getElementById('acnsSendCode').addEventListener('click', sendCode);
    document.getElementById('acnsResend').addEventListener('click', function () { if (state.cooldown <= 0) sendCode(); });
    document.getElementById('acnsVerify').addEventListener('click', verifyCode);
    document.getElementById('acnsEmail').addEventListener('keydown', function (e) { if (e.key === 'Enter') sendCode(); });
    document.getElementById('acnsCode').addEventListener('keydown', function (e) { if (e.key === 'Enter') verifyCode(); });

    document.getElementById('acnsSubmitPost').addEventListener('click', submitPost);
    document.querySelectorAll('#acnsComposerModal .acns-tabs button').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('#acnsComposerModal .acns-tabs button').forEach(function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        document.getElementById('acnsLinkField').style.display = b.dataset.kind === 'work' || b.dataset.kind === 'map' ? '' : 'none';
        document.getElementById('acnsMapFields').style.display = b.dataset.kind === 'map' ? '' : 'none';
      });
    });
    document.getElementById('acnsPostFile').addEventListener('change', function () {
      var file = this.files && this.files[0];
      if (!file) return;
      if (file.size > 3 * 1024 * 1024) { toast('图片不能超过 3MB', false); this.value = ''; return; }
      var reader = new FileReader();
      reader.onload = function () {
        document.getElementById('acnsPostCover').value = reader.result;
        toast('图片已载入，提交时会随内容上传', true);
      };
      reader.readAsDataURL(file);
    });
  }

  function openLogin() {
    buildModals();
    state.loginStep = 1;
    document.getElementById('acnsLoginStep1').style.display = '';
    document.getElementById('acnsLoginStep2').style.display = 'none';
    document.querySelectorAll('#acnsLoginModal .acns-steps span').forEach(function (s, i) { s.classList.toggle('on', i === 0); });
    var email = document.getElementById('acnsEmail');
    if (!email.value && state.email) email.value = state.email;
    document.getElementById('acnsLoginMsg1').textContent = '';
    document.getElementById('acnsLoginMsg2').textContent = '';
    openModal('acnsLoginModal');
    setTimeout(function () { email.focus(); }, 150);
  }

  function setMsg(id, text, ok) {
    var el = document.getElementById(id);
    if (!el) return;
    el.textContent = text || '';
    el.className = 'acns-msg ' + (ok ? 'ok' : 'err');
  }

  function sendCode() {
    var email = document.getElementById('acnsEmail').value.trim().toLowerCase();
    var btn = document.getElementById('acnsSendCode');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setMsg('acnsLoginMsg1', '请填写正确的邮箱地址'); return; }
    btn.disabled = true;
    btn.textContent = '发送中…';
    setMsg('acnsLoginMsg1', '');
    officialApi('/api/auth/email/send', { method: 'POST', body: JSON.stringify({ email: email }) }).then(function (data) {
      state.email = email;
      state.memberName = data.memberName || '';
      document.getElementById('acnsLoginStep1').style.display = 'none';
      document.getElementById('acnsLoginStep2').style.display = '';
      document.querySelectorAll('#acnsLoginModal .acns-steps span').forEach(function (s, i) { s.classList.toggle('on', i <= 1); });
      document.getElementById('acnsEmailHint').textContent = '验证码已发送至 ' + email.replace(/(.{2}).+(@.*)/, '$1****$2') + (state.memberName ? '，绑定成员：' + state.memberName : '') + '。10 分钟内有效。';
      startCooldown(60);
      document.getElementById('acnsCode').focus();
    }).catch(function (err) {
      setMsg('acnsLoginMsg1', err.message || '发送失败，请稍后重试');
    }).finally(function () {
      btn.disabled = false;
      btn.textContent = '获取验证码';
    });
  }

  function startCooldown(seconds) {
    state.cooldown = seconds;
    var btn = document.getElementById('acnsResend');
    if (!btn) return;
    btn.disabled = true;
    btn.textContent = state.cooldown + 's 后重发';
    clearInterval(state.timer);
    state.timer = setInterval(function () {
      state.cooldown -= 1;
      if (state.cooldown <= 0) {
        clearInterval(state.timer);
        btn.disabled = false;
        btn.textContent = '重新发送';
      } else {
        btn.textContent = state.cooldown + 's 后重发';
      }
    }, 1000);
  }

  function verifyCode() {
    var code = document.getElementById('acnsCode').value.trim();
    var btn = document.getElementById('acnsVerify');
    if (!/^\d{6}$/.test(code)) { setMsg('acnsLoginMsg2', '请输入 6 位数字验证码'); return; }
    btn.disabled = true;
    btn.textContent = '验证中…';
    setMsg('acnsLoginMsg2', '');
    officialApi('/api/auth/email/login', { method: 'POST', body: JSON.stringify({ email: state.email, code: code }) }).then(function (data) {
      var token = data.sessionToken || data.token;
      if (!token) throw new Error('登录返回缺少令牌');
      state.token = token;
      localStorage.setItem('xc_token', token);
      localStorage.setItem('acns_token', token);
      return loadMe();
    }).then(function () {
      closeModal();
      toast(state.me && state.me.member
        ? '登录成功，已绑定成员档案：' + state.me.member.name
        : '登录成功，当前为普通用户，管理员可在后台转为成员', true);
      renderNavState();
      window.dispatchEvent(new CustomEvent('acns:login', { detail: state.me }));
    }).catch(function (err) {
      setMsg('acnsLoginMsg2', err.message || '登录失败');
    }).finally(function () {
      btn.disabled = false;
      btn.textContent = '验证并登录';
    });
  }

  function applySiteName() {
    var path = location.pathname.replace(/\/index\.html$/, '/');
    var title = document.title.replace(/\s*·\s*国家公祭日版/g, '');
    if (MEMORIAL) {
      if (!/国家公祭日版/.test(title)) title += ' · 国家公祭日版';
    } else if (document.body && document.body.classList.contains('macau-theme')) {
      title = '热烈庆祝澳门回归祖国27周年 · 极光创工作室';
    } else if (/\/creator\//.test(path)) {
      title = '创作中心 · 极光创工作室';
    } else if (/\/blog\/post\//.test(path)) {
      title = title.replace(/\s*·\s*国家公祭日版/g, '');
    } else if (/\/blog\//.test(path)) {
      title = '极创博客 · 极光创工作室';
    } else if (/\/map\//.test(path)) {
      title = '地图库 - 极光创工作室';
    } else if (/\/Management\/member\//.test(path)) {
      title = '成员档案 · 极光创工作室';
    } else if (/\/Management\//.test(path)) {
      title = '管理层成员公示 - 极光创工作室';
    } else if (/\/review\//.test(path)) {
      title = '管理后台 · 极光创工作室';
    } else {
      title = '极光创工作室';
    }
    document.title = title;
    var desc = document.querySelector('meta[name="description"]');
    if (desc) desc.content = desc.content.replace(/国家公祭日版/g, '').replace(/\s+$/, '');
  }

  function blockScreen(message) {
    if (document.getElementById('acnsBlocked')) return;
    var el = document.createElement('div');
    el.id = 'acnsBlocked';
    el.style.cssText = 'position:fixed;inset:0;z-index:100003;background:#050506;color:#ece8df;display:flex;align-items:center;justify-content:center;text-align:center;padding:24px;';
    el.innerHTML = '<div><div style="font-size:10px;letter-spacing:.4em;color:#7d7970;margin-bottom:16px;">ACCOUNT BLOCKED</div><div style="font-family:var(--serif);font-size:26px;letter-spacing:.12em;margin-bottom:12px;">账号已被拉黑</div><div style="color:#8f8b82;font-size:13px;line-height:2;">' + esc(message || '该账号已被管理员拉黑，无法访问网站。') + '<br>如有疑问，请联系工作室管理员。</div><div style="margin-top:22px;"><a href="https://jgcgzs.github.io/acns/" style="color:#b9b3a6;font-size:12px;">返回首页</a></div></div>';
    document.body.appendChild(el);
  }

  function loadMe() {
    if (!state.token) return Promise.resolve(null);
    return api('/api/me').then(function (data) {
      state.me = data;
      renderNavState();
      return data;
    }).catch(function (err) {
      if (err.status === 401 || err.status === 403) {
        state.token = '';
        state.me = null;
        localStorage.removeItem('xc_token');
        localStorage.removeItem('acns_token');
        renderNavState();
        if (err.status === 403) blockScreen(err.message);
      }
      return null;
    });
  }

  /* ------------------------------------------------------------------ */
  /* 我的档案 / 任务                                                     */
  /* ------------------------------------------------------------------ */
  function openAccount() {
    buildModals();
    var body = document.getElementById('acnsAccountBody');
    body.innerHTML = '<div style="padding:40px;text-align:center;color:#8f8b82;">加载档案…</div>';
    openModal('acnsAccountModal');
    api('/api/me').then(function (data) {
      state.me = data;
      renderNavState();
      var m = data.member;
      var u = data.user || {};
      var pf = u.profile || {};
      var av = pf.avatar || (m ? avatarUrl(m) : (u.qq ? 'https://q2.qlogo.cn/headimg_dl?dst_uin=' + u.qq + '&spec=640' : ''));
      var displayName = pf.name || (m ? m.name : (u.name || '用户'));
      var roleLine = m
        ? esc(m.role || '成员') + ' · ' + esc((m.groups || []).join(' / ') || '未分组') + ' · 编号 ' + esc(m.id || '未录入')
        : '普通用户 · ' + esc(u.emailMasked || u.email || '') + ' · ' + esc(u.status === 'blocked' ? '已拉黑' : '正常');
      var tags = m
        ? '<span>QQ ' + esc(m.qqMasked) + '</span><span>' + esc(m.minid ? '迷你号 ' + m.minid : '迷你号未录入') + '</span>'
        : '<span>' + esc(u.emailMasked || '') + '</span><span>管理员可转为成员</span>';
      var tasks = (data.tasks || []).map(function (t) {
        return '<li class="' + (t.done ? 'done' : '') + '"><span class="mark">' + (t.done ? '✓' : '○') + '</span><span>' + esc(t.label) + '<br><span style="color:#6f6b63;font-size:11px;">' + esc(t.note || '') + '</span></span></li>';
      }).join('');
      var posts = (data.posts || []).map(function (p) {
        return '<div class="p"><span>' + esc(p.title) + '</span><span class="st ' + esc(p.status) + '">' + ({ pending: '待审核', approved: '已发布', rejected: '未通过', removed: '已下架', withdrawn: '已撤回' }[p.status] || p.status) + '</span></div>';
      }).join('') || '<div style="color:#6f6b63;font-size:12px;padding:12px 0;">还没有发布记录。</div>';
      body.innerHTML = [
        '<div class="acns-member-head">',
        av ? '<img src="' + esc(av) + '" alt="">' : '<div class="fallback">' + esc(displayName.charAt(0)) + '</div>',
        '<div><div class="nm">' + esc(displayName) + '</div><div class="rl">' + roleLine + '</div>',
        (pf.tagline ? '<div style="font-size:12px;color:#8f6c5e;margin-top:4px;">' + esc(pf.tagline) + '</div>' : ''),
        (pf.bio ? '<div style="font-size:12px;color:#7c6d61;line-height:1.8;margin-top:5px;max-width:420px;">' + esc(pf.bio) + '</div>' : ''),
        '<div class="tags">' + tags + '</div></div>',
        '</div>',
        '<div class="acns-stats"><div class="s"><b>' + (data.stats.total || 0) + '</b><span>全部内容</span></div><div class="s"><b>' + (data.stats.pending || 0) + '</b><span>待审核</span></div><div class="s"><b>' + (data.stats.approved || 0) + '</b><span>已发布</span></div><div class="s"><b>' + (data.stats.rejected || 0) + '</b><span>未通过</span></div></div>',
        '<div style="font-size:11px;letter-spacing:.18em;color:#8f8b82;margin:0 0 8px;">我的任务</div><ul class="acns-task-list">' + tasks + '</ul>',
        '<div style="font-size:11px;letter-spacing:.18em;color:#8f8b82;margin:0 0 8px;">我的发布</div><div class="acns-my-posts">' + posts + '</div>',
        '<div class="acns-actions"><a class="acns-btn" href="' + new URL('creator/', ROOT).href + '" style="text-decoration:none;">进入创作中心</a>' +
          '<button class="acns-btn ghost" id="acnsAccountPublish">发布内容</button>' +
          (m ? '<a class="acns-btn ghost" href="' + new URL('Management/member/', ROOT).href + '" style="text-decoration:none;">查看成员档案</a>' : '') +
          '<button class="acns-btn ghost" id="acnsLogout">退出登录</button></div>'
      ].join('');
      document.getElementById('acnsAccountPublish').addEventListener('click', function () { closeModal(); openComposer(); });
      document.getElementById('acnsLogout').addEventListener('click', logout);
    }).catch(function (err) {
      if (err.status === 403) { closeModal(); blockScreen(err.message); return; }
      body.innerHTML = '<div style="padding:30px;text-align:center;color:#c98f86;">' + esc(err.message) + '</div>';
    });
  }

  function logout() {
    officialApi('/api/auth/logout', { method: 'POST' }).catch(function () {});
    api('/api/auth/logout', { method: 'POST' }).catch(function () {});
    state.token = '';
    state.me = null;
    localStorage.removeItem('xc_token');
    localStorage.removeItem('acns_token');
    closeModal();
    renderNavState();
    toast('已退出登录', true);
  }

  /* ------------------------------------------------------------------ */
  /* 投稿                                                                */
  /* ------------------------------------------------------------------ */
  function openComposer() {
    if (!state.me) { openLogin(); return; }
    buildModals();
    document.getElementById('acnsPostMsg').textContent = '';
    document.getElementById('acnsPostTitle').value = '';
    document.getElementById('acnsPostContent').value = '';
    document.getElementById('acnsPostCover').value = '';
    document.getElementById('acnsPostLink').value = '';
    document.getElementById('acnsPostFile').value = '';
    document.getElementById('acnsMapTags').value = '';
    document.getElementById('acnsMapFields').style.display = 'none';
    document.getElementById('acnsLinkField').style.display = 'none';
    document.querySelectorAll('#acnsComposerModal .acns-tabs button').forEach(function (x, i) { x.classList.toggle('on', i === 0); });
    openModal('acnsComposerModal');
  }

  function submitPost() {
    var btn = document.getElementById('acnsSubmitPost');
    var kind = document.querySelector('#acnsComposerModal .acns-tabs button.on').dataset.kind;
    var payload = {
      kind: kind,
      title: document.getElementById('acnsPostTitle').value.trim(),
      category: document.getElementById('acnsPostCategory').value,
      content: document.getElementById('acnsPostContent').value.trim(),
      cover: document.getElementById('acnsPostCover').value.trim(),
      link: document.getElementById('acnsPostLink').value.trim(),
      platform: document.getElementById('acnsMapPlatform').value,
      mapType: document.getElementById('acnsMapType').value,
      mapStatus: document.getElementById('acnsMapStatus').value,
      tags: document.getElementById('acnsMapTags').value.trim()
    };
    if (payload.title.length < 2) { setMsg('acnsPostMsg', '标题至少 2 个字'); return; }
    if (payload.content.length < 3) { setMsg('acnsPostMsg', '正文至少 3 个字'); return; }
    btn.disabled = true;
    btn.textContent = '提交中…';
    setMsg('acnsPostMsg', '');
    api('/api/posts', { method: 'POST', body: JSON.stringify(payload) }).then(function (data) {
      closeModal();
      toast(data.message || '已提交审核', true);
      if (state.me) {
        if (/\/creator\//.test(location.pathname)) window.dispatchEvent(new CustomEvent('acns:me-changed'));
        else openAccount();
      }
    }).catch(function (err) {
      setMsg('acnsPostMsg', err.message || '提交失败');
    }).finally(function () {
      btn.disabled = false;
      btn.textContent = '提交审核';
    });
  }

  /* ------------------------------------------------------------------ */
  /* 首页公祭内容                                                        */
  /* ------------------------------------------------------------------ */
  function isHomePage() {
    return Boolean(document.getElementById('hero') && document.getElementById('notice') && document.getElementById('history'));
  }

  function renderHome() {
    if (!isHomePage()) return;
    var hero = document.getElementById('hero');
    hero.classList.add('memorial-hero');
    hero.innerHTML = [
      '<div class="mh-watermark">1937.12.13</div>',
      '<div class="container"><div class="hero-content">',
      '<div class="mh-kicker">NATIONAL MEMORIAL DAY · 国家公祭日</div>',
      '<h1>铭记历史<br><span class="hl">珍爱和平</span></h1>',
      '<div class="mh-sub">1937 年 12 月 13 日，侵华日军攻占南京，三十万同胞惨遭杀戮。<br>八十九年过去，山河无恙，记忆不能褪色。</div>',
      '<div class="mh-line"></div>',
      '<div class="mh-numbers">',
      '<div class="mh-num"><div class="n">30万</div><div class="l">遇难同胞</div></div>',
      '<div class="mh-num"><div class="n">6周</div><div class="l">持续屠杀</div></div>',
      '<div class="mh-num"><div class="n">89年</div><div class="l">1937 — 2026</div></div>',
      '</div>',
      '<div class="hero-actions"><a class="btn-primary" href="#memorial">在线公祭</a><a class="btn-outline" href="' + new URL('blog/', ROOT).href + '">进入博客</a><a class="btn-outline" href="' + new URL('Management/member/', ROOT).href + '">成员档案</a></div>',
      '<div class="mh-note">公祭日期间，本站以黑白素色呈现，暂停娱乐性内容推荐。以史为鉴，面向未来。</div>',
      '</div></div>'
    ].join('');

    var section = document.createElement('section');
    section.id = 'memorial';
    section.className = 'memorial-section';
    section.innerHTML = [
      '<div class="container">',
      '<div class="memorial-head"><div><h2>在线公祭</h2><div class="en">ONLINE MEMORIAL · 2026.12.13</div></div><div class="side">献一束白菊 · 点一盏烛光 · 撞一声和平钟</div></div>',
      '<div class="memorial-grid">',
      '<div><blockquote class="memorial-quote">昭昭前事，惕惕后人。<br>永矢弗谖，祈愿和平。<small>—— 南京大屠杀死难者国家公祭鼎铭文</small></blockquote>',
      '<div class="memorial-body"><p><strong>1937 年 12 月 13 日</strong>，南京沦陷。此后六周，侵华日军在南京及附近地区进行有组织、有计划、有预谋的大屠杀和奸淫、放火、抢劫等血腥暴行，大量平民及战俘被杀害，无数家庭支离破碎。</p>',
      '<p>2014 年 2 月 27 日，全国人民代表大会常务委员会决定，将 <strong>12 月 13 日</strong> 设立为南京大屠杀死难者国家公祭日。以国家之名，祭奠遇难同胞，铭记历史，警示未来。</p></div>',
      '<div class="memorial-facts"><div class="fact"><div class="n">30万</div><div class="l">遇难同胞</div></div><div class="fact"><div class="n">6周</div><div class="l">持续暴行</div></div><div class="fact"><div class="n">2014</div><div class="l">设立国家公祭日</div></div></div></div>',
      '<div><ul class="memorial-timeline">',
      '<li><div class="t">1937.12.13</div><div class="d"><b>南京沦陷。</b>侵华日军攻占南京，开始长达六周的大规模屠杀。</div></li>',
      '<li><div class="t">1938.01</div><div class="d"><b>暴行持续。</b>南京及附近地区大量平民与战俘遇难，遇难同胞总数达三十万以上。</div></li>',
      '<li><div class="t">1946—1948</div><div class="d"><b>正义审判。</b>远东国际军事法庭与南京审判战犯军事法庭对相关战犯进行审判。</div></li>',
      '<li><div class="t">2014.02.27</div><div class="d"><b>立法设立。</b>全国人大常委会决定将 12 月 13 日设立为南京大屠杀死难者国家公祭日。</div></li>',
      '<li><div class="t">2014.12.13</div><div class="d"><b>首次公祭。</b>首个国家公祭日，国家公祭仪式在侵华日军南京大屠杀遇难同胞纪念馆举行。</div></li>',
      '<li><div class="t">2015.10.09</div><div class="d"><b>世界记忆。</b>《南京大屠杀档案》被列入联合国教科文组织《世界记忆名录》。</div></li>',
      '</ul></div></div>',
      '<div style="margin-top:44px;"><div class="memorial-head"><div><h2 style="font-size:22px;">云祭奠</h2><div class="en">TRIBUTE</div></div><div class="side" id="acnsTributeTotal"></div></div>',
      '<div class="tribute-grid">',
      '<div class="tribute-card" data-tribute="flower"><div class="ic">❀</div><div class="nm">献花</div><div class="ct">已有 <b id="acnsFlowerCount">0</b> 人献花</div><button type="button" data-tribute-btn="flower">献上一枝白菊</button></div>',
      '<div class="tribute-card" data-tribute="candle"><div class="ic">✦</div><div class="nm">点烛</div><div class="ct">已有 <b id="acnsCandleCount">0</b> 人点烛</div><button type="button" data-tribute-btn="candle">点亮一盏烛光</button></div>',
      '<div class="tribute-card" data-tribute="bell"><div class="ic">◉</div><div class="nm">撞钟</div><div class="ct">已有 <b id="acnsBellCount">0</b> 人撞钟</div><button type="button" data-tribute-btn="bell">撞响和平之钟</button></div>',
      '</div>',
      '<div class="memorial-message-box"><div class="row"><input id="acnsMsgName" maxlength="20" placeholder="署名（可留空，默认匿名）"></div><textarea id="acnsMsgContent" maxlength="200" placeholder="写下你的公祭寄语，审核通过后展示……"></textarea><button class="submit" id="acnsMsgSubmit">提交寄语</button><div class="tip">寄语需经管理员审核，通过后展示于下方。</div></div>',
      '<div class="memorial-messages" id="acnsMessages"><div class="empty">加载寄语中…</div></div>',
      '</div>',
      '<div style="margin-top:54px;border-top:1px solid #2a2a2d;padding-top:40px;">',
      '<div class="memorial-head"><div><h2 style="font-size:22px;">成员作品动态</h2><div class="en">MEMBER WORKS</div></div><div class="side"><a href="' + new URL('blog/', ROOT).href + '" style="color:#9b968b;">全部动态 →</a></div></div>',
      '<div class="works-feed" id="acnsWorksFeed"><div class="works-empty">登录后可发布作品动态，审核通过后展示。</div></div>',
      '</div>',
      '</div>'
    ].join('');
    hero.parentNode.insertBefore(section, hero.nextSibling);

    bindMemorial();
    loadMemorial();
    loadWorks();
  }

  function bindMemorial() {
    document.querySelectorAll('[data-tribute-btn]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var type = btn.dataset.tributeBtn;
        btn.disabled = true;
        api('/api/memorial/tribute', { method: 'POST', body: JSON.stringify({ type: type }) }).then(function (data) {
          updateTributes(data.tributes);
          btn.textContent = '已致哀';
          var card = btn.closest('.tribute-card');
          if (card) card.classList.add('done');
          toast({ flower: '已献上一枝白菊', candle: '已点亮一盏烛光', bell: '已撞响和平之钟' }[type] || '已完成', true);
        }).catch(function (err) {
          btn.disabled = false;
          toast(err.message || '操作失败', false);
        });
      });
    });
    var submit = document.getElementById('acnsMsgSubmit');
    if (submit) {
      submit.addEventListener('click', function () {
        var content = document.getElementById('acnsMsgContent').value.trim();
        if (content.length < 2) { toast('寄语至少 2 个字', false); return; }
        submit.disabled = true;
        api('/api/memorial/messages', {
          method: 'POST',
          body: JSON.stringify({ name: document.getElementById('acnsMsgName').value.trim() || '匿名', content: content })
        }).then(function (data) {
          document.getElementById('acnsMsgContent').value = '';
          toast(data.message || '寄语已提交审核', true);
        }).catch(function (err) {
          toast(err.message || '提交失败', false);
        }).finally(function () { submit.disabled = false; });
      });
    }
  }

  function updateTributes(t) {
    if (!t) return;
    ['flower', 'candle', 'bell'].forEach(function (k) {
      var el = document.getElementById('acns' + k.charAt(0).toUpperCase() + k.slice(1) + 'Count');
      if (el) el.textContent = t[k] || 0;
    });
    var total = document.getElementById('acnsTributeTotal');
    if (total) total.textContent = '累计 ' + ((t.flower || 0) + (t.candle || 0) + (t.bell || 0)) + ' 次致哀';
  }

  function loadMemorial() {
    api('/api/memorial').then(function (data) {
      updateTributes(data.tributes);
      var wrap = document.getElementById('acnsMessages');
      if (!wrap) return;
      if (!data.messages || !data.messages.length) {
        wrap.innerHTML = '<div class="empty">还没有审核通过的寄语，欢迎写下第一句。</div>';
        return;
      }
      wrap.innerHTML = data.messages.map(function (m) {
        return '<div class="msg"><div class="who"><span>' + esc(m.name || '匿名') + '</span><span>' + fmtDate(m.createdAt) + '</span></div><div class="txt">' + esc(m.content) + '</div></div>';
      }).join('');
    }).catch(function () {
      var wrap = document.getElementById('acnsMessages');
      if (wrap) wrap.innerHTML = '<div class="empty">公祭服务未连接，请通过工作室服务器访问。</div>';
    });
  }

  function loadWorks() {
    var feed = document.getElementById('acnsWorksFeed');
    if (!feed) return;
    api('/api/posts?limit=6').then(function (data) {
      if (!data.posts || !data.posts.length) {
        feed.innerHTML = '<div class="works-empty" style="grid-column:1/-1;">暂无已发布的成员作品。登录后可发布作品动态，审核通过后展示。</div>';
        return;
      }
      feed.innerHTML = data.posts.map(function (p) {
        var cover = p.cover ? '<div style="margin:-20px -20px 16px;height:150px;overflow:hidden;border-bottom:1px solid #2a2a2d;"><img src="' + esc(p.cover) + '" alt="" style="width:100%;height:100%;object-fit:cover;"></div>' : '';
        return '<a class="work-feed-card" href="' + new URL('blog/post/?id=local-' + p.id, ROOT).href + '">' + cover +
          '<div class="kind">' + (p.kind === 'work' ? '作品' : '动态') + '</div>' +
          '<div class="ttl">' + esc(p.title) + '</div>' +
          '<div class="meta"><span>' + esc(p.author) + '</span><span>' + fmtDate(p.createdAt) + '</span></div>' +
          '<div class="sum">' + esc(String(p.content || '').replace(/[#*`>\-\[\]()]/g, ' ').replace(/\s+/g, ' ').slice(0, 90)) + '</div></a>';
      }).join('');
    }).catch(function () {
      feed.innerHTML = '<div class="works-empty" style="grid-column:1/-1;">作品服务未连接，请通过工作室服务器访问。</div>';
    });
  }

  /* ------------------------------------------------------------------ */
  /* 启动                                                                */
  /* ------------------------------------------------------------------ */
  function boot() {
    applySiteName();
    mountChrome();
    buildModals();
    if (MEMORIAL && isHomePage()) renderHome();
    if (state.token) loadMe();
    if (MEMORIAL) {
      var end = Number(window.ACNS_CONFIG && window.ACNS_CONFIG.MEMORIAL_END) || 0;
      var wait = end - Date.now();
      if (wait > 0 && wait < 24 * 60 * 60 * 1000) {
        setTimeout(function () { location.reload(); }, wait + 1500);
      }
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.ACNS = {
    api: api,
    openLogin: openLogin,
    openComposer: openComposer,
    openAccount: openAccount,
    state: state
  };
})();
