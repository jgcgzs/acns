'use strict';

/**
 * 极光创工作室 · 国家公祭日版
 * 单文件服务端：静态站点 + QQ 邮箱验证码登录 + 成员档案绑定 + 投稿审核 + 在线公祭
 * 数据使用 data/db.json，避免额外数据库依赖。
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const nodemailer = require('nodemailer');
const config = require('./config');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.TRUST_PROXY);

const DATA = config.DATA_DIR;
const DB_FILE = path.join(DATA, 'db.json');
const ADMIN_FILE = path.join(DATA, 'admin.json');
const MEMBERS_FILE = fs.existsSync(path.join(DATA, 'members.json'))
  ? path.join(DATA, 'members.json')
  : path.join(config.ROOT, 'data', 'members.json');
const UPLOAD_DIR = path.join(DATA, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const CATEGORIES = ['工作室动态', '地图开发', '建筑教程', '玩法设计', '成员访谈', '活动记录', '国家公祭日'];
const TRIBUTE_KEYS = ['flower', 'candle', 'bell'];

/* ------------------------------------------------------------------ */
/* 存储                                                                */
/* ------------------------------------------------------------------ */

function loadJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

const defaultDb = () => ({
  posts: [],
  messages: [],
  bindings: {},
  tributes: { flower: 0, candle: 0, bell: 0 },
  sessions: {},
  nextPostId: 1,
  nextMessageId: 1,
});

let db = loadJson(DB_FILE, defaultDb());
for (const key of ['posts', 'messages', 'sessions']) if (!Array.isArray(db[key]) && typeof db[key] !== 'object') db[key] = [];
if (!db.posts) db.posts = [];
if (!db.messages) db.messages = [];
if (!db.sessions) db.sessions = {};
if (!db.bindings) db.bindings = {};
if (!db.tributes) db.tributes = { flower: 0, candle: 0, bell: 0 };
if (!Number.isInteger(db.nextPostId)) db.nextPostId = 1;
if (!Number.isInteger(db.nextMessageId)) db.nextMessageId = 1;

function saveDb() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_FILE);
}

function pruneSessions() {
  const now = Date.now();
  let changed = false;
  for (const [hash, s] of Object.entries(db.sessions)) {
    if (!s || s.expiresAt <= now) {
      delete db.sessions[hash];
      changed = true;
    }
  }
  if (changed) saveDb();
}
pruneSessions();

const membersData = loadJson(MEMBERS_FILE, { members: [] });
const members = Array.isArray(membersData.members) ? membersData.members : [];
const memberByName = new Map(members.map((m) => [m.name, m]));

// 地图库 / 成员库 / 动态库：已从 GitHub Issues 迁移到服务器，不再由页面直连 GitHub
const CONTENT_FILE = fs.existsSync(path.join(DATA, 'content.json'))
  ? path.join(DATA, 'content.json')
  : path.join(config.ROOT, 'data', 'content.json');
const contentData = loadJson(CONTENT_FILE, { members: [], maps: [], blogs: [] });
const content = {
  members: Array.isArray(contentData.members) ? contentData.members : [],
  maps: Array.isArray(contentData.maps) ? contentData.maps : [],
  blogs: Array.isArray(contentData.blogs) ? contentData.blogs : [],
};
if (!content.members.length && !content.maps.length && !content.blogs.length) {
  console.warn('[data] 未找到 data/content.json，请先运行 npm run seed 迁移数据');
}

/* ------------------------------------------------------------------ */
/* 管理员密钥                                                          */
/* ------------------------------------------------------------------ */

function scryptHash(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function writeAdminKeyFile(key) {
  try {
    fs.mkdirSync(path.dirname(config.ADMIN_KEY_FILE), { recursive: true });
    const content = [
      '极光创工作室 · 国家公祭日版',
      '管理员审核密钥（请勿外传）',
      '========================================',
      `审核网站：${config.REVIEW_URL}`,
      `管理员密钥：${key}`,
      `生成时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`,
      '========================================',
      '说明：',
      '1. 该密钥仅用于审核站登录，可审核成员投稿、公祭留言、绑定成员 QQ。',
      '2. 请勿把本文件发给他人；如泄露请运行 node server/admin-key.js --rotate 重新生成。',
      '3. 本文件由服务器首次启动时自动生成。',
      '',
    ].join('\r\n');
    fs.writeFileSync(config.ADMIN_KEY_FILE, content, 'utf8');
    return true;
  } catch (err) {
    console.error('[admin] 无法写入桌面密钥文件:', err.message);
    return false;
  }
}

function ensureAdmin() {
  if (fs.existsSync(ADMIN_FILE)) return;
  const key = 'ACNS-' + crypto.randomBytes(9).toString('base64url').toUpperCase().replace(/[-_]/g, '').match(/.{1,4}/g).slice(0, 4).join('-');
  const salt = crypto.randomBytes(16).toString('hex');
  const record = { salt, hash: scryptHash(key, salt), createdAt: new Date().toISOString() };
  fs.writeFileSync(ADMIN_FILE, JSON.stringify(record, null, 2), 'utf8');
  writeAdminKeyFile(key);
  console.log('[admin] 已生成管理员密钥并写入:', config.ADMIN_KEY_FILE);
}

function verifyAdminKey(key) {
  const record = loadJson(ADMIN_FILE, null);
  if (!record || !record.salt || !record.hash) return false;
  const input = Buffer.from(scryptHash(String(key || ''), record.salt), 'hex');
  const expected = Buffer.from(record.hash, 'hex');
  return input.length === expected.length && crypto.timingSafeEqual(input, expected);
}

ensureAdmin();

/* ------------------------------------------------------------------ */
/* 工具                                                                */
/* ------------------------------------------------------------------ */

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function nowMs() {
  return Date.now();
}

const buckets = new Map();
function rateLimit(key, max, windowMs) {
  const now = nowMs();
  const item = buckets.get(key);
  if (!item || item.reset <= now) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return true;
  }
  if (item.count >= max) return false;
  item.count += 1;
  return true;
}

function clientIp(req) {
  return (req.ip || req.socket.remoteAddress || 'unknown').replace(/^::ffff:/, '');
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

function setSessionCookie(res, name, token, maxAgeSeconds) {
  res.cookie(name, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: /^https:/i.test(config.PUBLIC_ORIGIN),
    path: '/',
    maxAge: maxAgeSeconds * 1000,
  });
}

function issueSession(kind, memberName, ttlSeconds) {
  const token = crypto.randomBytes(32).toString('base64url');
  const hash = sha256(token);
  db.sessions[hash] = {
    kind,
    member: memberName || null,
    createdAt: nowMs(),
    expiresAt: nowMs() + ttlSeconds * 1000,
    ip: '',
  };
  saveDb();
  return { token, hash, ttlSeconds };
}

function readSession(req, kind) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim() || parseCookies(req)[kind === 'review' ? 'acns_review' : 'acns_session'];
  if (!token) return null;
  const hash = sha256(token);
  const session = db.sessions[hash];
  if (!session || session.expiresAt <= nowMs() || session.kind !== kind) return null;
  return { ...session, hash, token };
}

function requireMember(req, res, next) {
  const session = readSession(req, 'member');
  if (!session) return res.status(401).json({ error: '请先登录' });
  const member = memberByName.get(session.member);
  if (!member) return res.status(401).json({ error: '成员档案不存在' });
  req.session = session;
  req.member = member;
  next();
}

function requireAdmin(req, res, next) {
  const session = readSession(req, 'review');
  if (!session) return res.status(401).json({ error: '请先登录审核站' });
  req.session = session;
  next();
}

function maskQQ(qq) {
  const s = String(qq || '');
  if (s.length <= 4) return '****';
  return s.slice(0, 2) + '****' + s.slice(-2);
}

function publicMember(member) {
  return {
    name: member.name,
    role: member.role || '',
    groups: member.groups || [],
    minid: member.minid || '',
    id: member.id || '',
    joinDate: member.joinDate || '',
    avatar: member.avatar || '',
    bio: member.bio || '',
    qqMasked: maskQQ(member.qq),
  };
}

function resolveMemberByQQ(qq) {
  const boundName = db.bindings[qq];
  if (boundName && memberByName.has(boundName)) return { member: memberByName.get(boundName), via: 'manual' };
  const member = members.find((m) => String(m.qq) === String(qq));
  if (member) return { member, via: 'archive' };
  return null;
}

function safeJson(res, status, body) {
  res.status(status).set('Cache-Control', 'no-store').json(body);
}

/* ------------------------------------------------------------------ */
/* 邮件                                                                */
/* ------------------------------------------------------------------ */

let transporter = null;
if (config.MAIL_MODE === 'smtp') {
  transporter = nodemailer.createTransport({
    host: config.SMTP.host,
    port: config.SMTP.port,
    secure: config.SMTP.secure,
    auth: { user: config.SMTP.user, pass: config.SMTP.pass },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 20000,
  });
}

const memoryCodes = new Map();

async function sendCodeMail(email, code) {
  if (config.MAIL_MODE === 'memory' || config.IS_TEST) {
    memoryCodes.set(email, code);
    console.log(`[mail:memory] ${email} -> ${code}`);
    return { mode: 'memory' };
  }
  if (!transporter) throw new Error('邮件服务未配置，请联系管理员');
  await transporter.sendMail({
    from: config.SMTP.from,
    to: email,
    subject: '【极光创工作室】国家公祭日版登录验证码',
    text: `你的登录验证码是 ${code}，10 分钟内有效。\n\n极光创工作室 · 国家公祭日版\n铭记历史，勿忘国耻。`,
    html: `<div style="background:#0b0b0c;color:#e8e4da;padding:28px;font-family:-apple-system,'Microsoft YaHei',sans-serif;">
      <div style="max-width:520px;margin:0 auto;border:1px solid #2a2a2d;padding:28px;">
        <div style="font-size:12px;letter-spacing:3px;color:#8f8b82;">1937.12.13 — 南京大屠杀死难者国家公祭日</div>
        <h2 style="font-weight:500;letter-spacing:2px;margin:18px 0 10px;">登录验证码</h2>
        <p style="color:#b9b4a9;font-size:14px;">你正在登录极光创工作室国家公祭日版，请输入以下验证码：</p>
        <div style="font-size:34px;letter-spacing:10px;color:#fff;margin:22px 0;border-top:1px solid #2a2a2d;border-bottom:1px solid #2a2a2d;padding:18px 0;text-align:center;">${code}</div>
        <p style="color:#7d7970;font-size:12px;line-height:1.8;">验证码 10 分钟内有效。若非本人操作，请忽略本邮件。<br>铭记历史，缅怀先烈，珍爱和平，开创未来。</p>
      </div>
    </div>`,
  });
  return { mode: 'smtp' };
}

/* ------------------------------------------------------------------ */
/* 中间件                                                              */
/* ------------------------------------------------------------------ */

app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.set('X-Frame-Options', 'SAMEORIGIN');
  if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
  next();
});

// GitHub Pages 静态站跨域访问服务器数据/登录接口
const ALLOWED_ORIGINS = new Set(config.ALLOWED_ORIGINS);
app.use((req, res, next) => {
  const origin = req.headers.origin || '';
  const allowed = origin && (ALLOWED_ORIGINS.has(origin) || /^https:\/\/[a-z0-9-]+\.github\.io$/i.test(origin));
  if (allowed) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Vary', 'Origin');
    res.set('Access-Control-Allow-Credentials', 'true');
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.set('Access-Control-Max-Age', '86400');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(allowed ? 204 : 403);
  next();
});

app.use(express.json({ limit: '8mb' }));

// 禁止直接访问服务端与数据文件
app.use((req, res, next) => {
  if (/^\/(?:server|data|tests|scripts|node_modules|\.git|\.env|package(?:-lock)?\.json)/i.test(req.path)) {
    return res.status(404).send('Not Found');
  }
  next();
});

app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '1d', fallthrough: false }));

/* ------------------------------------------------------------------ */
/* 公共接口                                                            */
/* ------------------------------------------------------------------ */

app.get('/api/health', (req, res) => {
  res.json({ ok: true, site: 'acns', edition: 'national-memorial-day', time: new Date().toISOString() });
});

app.get('/api/config', (req, res) => {
  res.json({
    site: config.SITE_NAME,
    edition: '国家公祭日版',
    memorialYear: config.MEMORIAL_YEAR,
    mail: config.MAIL_MODE === 'disabled' ? 'unconfigured' : 'ready',
    reviewUrl: '/review/',
  });
});

app.get('/api/members', (req, res) => {
  res.json({ members: members.map(publicMember) });
});

// 地图库 / 成员库 / 动态库（服务器数据）
function contentList(type) {
  if (type === 'members' || type === 'member') return content.members;
  if (type === 'maps' || type === 'map') return content.maps;
  if (type === 'blogs' || type === 'blog') return content.blogs;
  return null;
}

app.get('/api/issues/:type', (req, res) => {
  const list = contentList(String(req.params.type));
  if (!list) return safeJson(res, 404, { error: '数据类型不存在' });
  res.set('Cache-Control', 'public, max-age=120');
  res.json(list);
});

app.get('/api/issues/:type/:number', (req, res) => {
  const list = contentList(String(req.params.type));
  if (!list) return safeJson(res, 404, { error: '数据类型不存在' });
  const number = Number.parseInt(req.params.number, 10);
  const issue = list.find((item) => Number(item.number) === number);
  if (!issue) return safeJson(res, 404, { error: '记录不存在' });
  res.set('Cache-Control', 'public, max-age=300');
  res.json(issue);
});

/* ------------------------------------------------------------------ */
/* 登录                                                                */
/* ------------------------------------------------------------------ */

app.post('/api/auth/send-code', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const ip = clientIp(req);
  if (!/^\d{5,12}@qq\.com$/.test(email)) return safeJson(res, 400, { error: '请填写正确的 QQ 邮箱，例如 123456@qq.com' });
  if (!rateLimit('send:ip:' + ip, 10, 60 * 60 * 1000)) return safeJson(res, 429, { error: '操作过于频繁，请稍后再试' });
  if (!rateLimit('send:email:' + email, 5, 60 * 60 * 1000)) return safeJson(res, 429, { error: '该邮箱验证码发送过于频繁' });
  if (!rateLimit('send:cold:' + email, 1, 60 * 1000)) return safeJson(res, 429, { error: '请 60 秒后再获取验证码' });

  const qq = email.split('@')[0];
  const hit = resolveMemberByQQ(qq);
  if (!hit) return safeJson(res, 403, { error: '未在成员档案中找到该 QQ 号，请联系管理员绑定后再登录' });

  const code = String(crypto.randomInt(100000, 1000000));
  memoryCodes.set(email, code);
  db.codes = db.codes || {};
  db.codes[email] = {
    hash: sha256(email + ':' + code + ':' + config.SESSION_SECRET),
    expiresAt: nowMs() + config.CODE_TTL_SECONDS * 1000,
    attempts: 0,
    ip,
  };
  saveDb();

  try {
    await sendCodeMail(email, code);
    const body = { ok: true, expiresIn: config.CODE_TTL_SECONDS, memberName: hit.member.name, qqMasked: maskQQ(qq) };
    if (config.IS_TEST) body.devCode = code;
    return safeJson(res, 200, body);
  } catch (err) {
    console.error('[mail] 发送失败:', err.message);
    return safeJson(res, 502, { error: '验证码邮件发送失败，请稍后重试或联系管理员' });
  }
});

app.post('/api/auth/verify', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const code = String(req.body?.code || '').replace(/\s+/g, '');
  const ip = clientIp(req);
  if (!/^\d{5,12}@qq\.com$/.test(email)) return safeJson(res, 400, { error: '邮箱格式不正确' });
  if (!/^\d{6}$/.test(code)) return safeJson(res, 400, { error: '请输入 6 位验证码' });
  if (!rateLimit('verify:ip:' + ip, 30, 10 * 60 * 1000)) return safeJson(res, 429, { error: '尝试次数过多，请稍后再试' });

  const record = (db.codes || {})[email];
  if (!record) return safeJson(res, 400, { error: '请先获取验证码' });
  if (record.expiresAt <= nowMs()) {
    delete db.codes[email];
    saveDb();
    return safeJson(res, 400, { error: '验证码已过期，请重新获取' });
  }
  if (record.attempts >= 5) return safeJson(res, 429, { error: '验证码错误次数过多，请重新获取' });

  const expected = sha256(email + ':' + code + ':' + config.SESSION_SECRET);
  if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(record.hash))) {
    record.attempts += 1;
    saveDb();
    return safeJson(res, 400, { error: '验证码不正确' });
  }

  const qq = email.split('@')[0];
  const hit = resolveMemberByQQ(qq);
  if (!hit) return safeJson(res, 403, { error: '未找到绑定的成员档案' });

  delete db.codes[email];
  const ttl = config.SESSION_DAYS * 24 * 60 * 60;
  const session = issueSession('member', hit.member.name, ttl);
  db.sessions[session.hash].ip = ip;
  saveDb();
  setSessionCookie(res, 'acns_session', session.token, ttl);

  return safeJson(res, 200, {
    ok: true,
    token: session.token,
    member: publicMember(hit.member),
    via: hit.via,
    expiresAt: nowMs() + ttl * 1000,
  });
});

app.post('/api/auth/logout', (req, res) => {
  const session = readSession(req, 'member');
  if (session) {
    delete db.sessions[session.hash];
    saveDb();
  }
  res.clearCookie('acns_session', { path: '/' });
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ */
/* 当前成员                                                            */
/* ------------------------------------------------------------------ */

app.get('/api/me', (req, res) => {
  const session = readSession(req, 'member');
  if (!session) return safeJson(res, 401, { error: '未登录' });
  const member = memberByName.get(session.member);
  if (!member) return safeJson(res, 401, { error: '成员档案不存在' });
  const myPosts = db.posts.filter((p) => p.author === member.name);
  const pending = myPosts.filter((p) => p.status === 'pending').length;
  const approved = myPosts.filter((p) => p.status === 'approved').length;
  const rejected = myPosts.filter((p) => p.status === 'rejected').length;
  res.json({
    member: publicMember(member),
    tasks: [
      { key: 'bind', label: '绑定成员档案', done: true, note: `已通过 QQ ${member.qq ? maskQQ(member.qq) : maskQQ(session.member)} 锁定` },
      { key: 'profile', label: '完善档案信息', done: Boolean(member.bio && member.avatar), note: member.bio ? '简介已填写' : '可在成员档案中补充简介' },
      { key: 'publish', label: '发布作品动态', done: approved > 0, note: approved > 0 ? `已发布 ${approved} 条` : '登录后可投稿，审核通过后展示' },
    ],
    stats: { total: myPosts.length, pending, approved, rejected },
    posts: myPosts.slice().sort((a, b) => b.createdAt - a.createdAt).map((p) => publicPost(p, false, req)),
  });
});

/* ------------------------------------------------------------------ */
/* 投稿                                                                */
/* ------------------------------------------------------------------ */

function requestOrigin(req) {
  if (!req) return '';
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = req.get('host') || '';
  return host ? `${proto}://${host}` : '';
}

function absoluteUploads(req, value) {
  if (!value || typeof value !== 'string') return value;
  const origin = requestOrigin(req);
  if (!origin) return value;
  let out = value;
  if (out.startsWith('/uploads/')) out = origin + out;
  out = out.replace(/(["'(])\/uploads\//g, '$1' + origin + '/uploads/');
  return out;
}

function publicPost(post, includeContent, req) {
  const out = {
    id: post.id,
    kind: post.kind,
    title: post.title,
    category: post.category,
    cover: absoluteUploads(req, post.cover || ''),
    link: post.link || '',
    status: post.status,
    author: post.author,
    authorQQ: maskQQ(post.authorQQ),
    createdAt: post.createdAt,
    reviewedAt: post.reviewedAt || null,
    reviewNote: post.reviewNote || '',
  };
  if (includeContent || post.status === 'approved') out.content = absoluteUploads(req, post.content);
  return out;
}

function saveCover(cover) {
  if (!cover) return '';
  const value = String(cover).trim();
  if (/^https?:\/\//i.test(value)) return value.slice(0, 1000);
  const match = value.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) throw new Error('封面仅支持 http(s) 图片或上传图片');
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (buffer.length > 3 * 1024 * 1024) throw new Error('封面图片不能超过 3MB');
  const name = crypto.randomBytes(12).toString('hex') + '.' + ext;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buffer);
  return '/uploads/' + name;
}

app.post('/api/posts', requireMember, (req, res) => {
  if (!rateLimit('post:' + req.member.name, 6, 60 * 60 * 1000)) return safeJson(res, 429, { error: '投稿过于频繁，请稍后再试' });
  const kind = req.body?.kind === 'work' ? 'work' : 'dynamic';
  const title = String(req.body?.title || '').trim();
  const category = String(req.body?.category || '工作室动态').trim();
  const content = String(req.body?.content || '').trim();
  const link = String(req.body?.link || '').trim();
  if (title.length < 2 || title.length > 80) return safeJson(res, 400, { error: '标题需为 2-80 个字' });
  if (!CATEGORIES.includes(category)) return safeJson(res, 400, { error: '分类不正确' });
  if (content.length < 3 || content.length > 5000) return safeJson(res, 400, { error: '正文需为 3-5000 个字' });
  if (link && !/^https?:\/\//i.test(link)) return safeJson(res, 400, { error: '作品链接必须以 http(s):// 开头' });

  let cover = '';
  try {
    cover = saveCover(req.body?.cover || '');
  } catch (err) {
    return safeJson(res, 400, { error: err.message });
  }

  const post = {
    id: db.nextPostId++,
    kind,
    title,
    category,
    content,
    cover,
    link,
    status: 'pending',
    author: req.member.name,
    authorQQ: req.member.qq || '',
    createdAt: nowMs(),
    reviewedAt: null,
    reviewNote: '',
  };
  db.posts.push(post);
  saveDb();
  res.status(201).json({ ok: true, post: publicPost(post, true, req), message: '已提交审核，审核通过后展示' });
});

app.get('/api/posts', (req, res) => {
  const kind = req.query.kind;
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 100);
  let list = db.posts.filter((p) => p.status === 'approved');
  if (kind === 'work' || kind === 'dynamic') list = list.filter((p) => p.kind === kind);
  list = list.sort((a, b) => b.createdAt - a.createdAt).slice(0, limit).map((p) => publicPost(p, false, req));
  res.json({ posts: list });
});

app.get('/api/posts/:id', (req, res) => {
  const id = Number.parseInt(String(req.params.id).replace(/^local-/, ''), 10);
  if (!Number.isFinite(id)) return safeJson(res, 400, { error: '文章编号不正确' });
  const post = db.posts.find((p) => p.id === id);
  if (!post) return safeJson(res, 404, { error: '文章不存在' });
  const session = readSession(req, 'member');
  const admin = readSession(req, 'review');
  if (post.status !== 'approved' && !admin && (!session || session.member !== post.author)) {
    return safeJson(res, 404, { error: '文章不存在或尚未通过审核' });
  }
  res.json({ post: publicPost(post, true, req) });
});

/* ------------------------------------------------------------------ */
/* 在线公祭                                                            */
/* ------------------------------------------------------------------ */

app.get('/api/memorial', (req, res) => {
  const messages = db.messages
    .filter((m) => m.status === 'approved')
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 30)
    .map((m) => ({ id: m.id, name: m.name, content: m.content, createdAt: m.createdAt }));
  res.json({ tributes: db.tributes, messages, totalMessages: messages.length });
});

app.post('/api/memorial/tribute', (req, res) => {
  const type = String(req.body?.type || '');
  if (!TRIBUTE_KEYS.includes(type)) return safeJson(res, 400, { error: '类型不正确' });
  const ip = clientIp(req);
  if (!rateLimit('tribute:' + ip + ':' + type, 3, 10 * 1000)) return safeJson(res, 429, { error: '请稍后再献' });
  db.tributes[type] = (db.tributes[type] || 0) + 1;
  saveDb();
  res.json({ ok: true, tributes: db.tributes });
});

app.post('/api/memorial/messages', (req, res) => {
  const name = String(req.body?.name || '匿名').trim().slice(0, 20) || '匿名';
  const content = String(req.body?.content || '').trim();
  if (content.length < 2 || content.length > 200) return safeJson(res, 400, { error: '留言需为 2-200 个字' });
  if (!rateLimit('msg:' + clientIp(req), 3, 10 * 60 * 1000)) return safeJson(res, 429, { error: '留言过于频繁' });
  const msg = { id: db.nextMessageId++, name, content, status: 'pending', createdAt: nowMs(), ip: clientIp(req) };
  db.messages.push(msg);
  saveDb();
  res.status(201).json({ ok: true, message: '留言已提交，审核通过后展示' });
});

/* ------------------------------------------------------------------ */
/* 审核站                                                              */
/* ------------------------------------------------------------------ */

app.post('/api/review/login', (req, res) => {
  const key = String(req.body?.key || '').trim();
  const ip = clientIp(req);
  if (!rateLimit('review:' + ip, 10, 10 * 60 * 1000)) return safeJson(res, 429, { error: '尝试次数过多，请稍后再试' });
  if (!key || !verifyAdminKey(key)) return safeJson(res, 401, { error: '管理员密钥不正确' });
  const ttl = config.ADMIN_SESSION_HOURS * 60 * 60;
  const session = issueSession('review', null, ttl);
  db.sessions[session.hash].ip = ip;
  saveDb();
  res.cookie('acns_review', session.token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: /^https:/i.test(config.PUBLIC_ORIGIN),
    path: '/',
    maxAge: ttl * 1000,
  });
  res.json({ ok: true, token: session.token, expiresAt: nowMs() + ttl * 1000 });
});

app.get('/api/review/me', requireAdmin, (req, res) => {
  res.json({ ok: true, expiresAt: req.session.expiresAt });
});

app.get('/api/review/posts', requireAdmin, (req, res) => {
  const status = String(req.query.status || 'pending');
  let list = db.posts;
  if (status !== 'all') list = list.filter((p) => p.status === status);
  list = list.slice().sort((a, b) => b.createdAt - a.createdAt).map((p) => publicPost(p, true, req));
  res.json({ posts: list });
});

app.post('/api/review/posts/:id', requireAdmin, (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const post = db.posts.find((p) => p.id === id);
  if (!post) return safeJson(res, 404, { error: '投稿不存在' });
  const action = String(req.body?.action || '');
  if (action !== 'approve' && action !== 'reject') return safeJson(res, 400, { error: '操作不正确' });
  post.status = action === 'approve' ? 'approved' : 'rejected';
  post.reviewNote = String(req.body?.note || '').slice(0, 300);
  post.reviewedAt = nowMs();
  post.reviewedBy = 'admin';
  saveDb();
  res.json({ ok: true, post: publicPost(post, true, req) });
});

app.get('/api/review/messages', requireAdmin, (req, res) => {
  const status = String(req.query.status || 'pending');
  let list = db.messages;
  if (status !== 'all') list = list.filter((m) => m.status === status);
  list = list.slice().sort((a, b) => b.createdAt - a.createdAt);
  res.json({ messages: list });
});

app.post('/api/review/messages/:id', requireAdmin, (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const msg = db.messages.find((m) => m.id === id);
  if (!msg) return safeJson(res, 404, { error: '留言不存在' });
  const action = String(req.body?.action || '');
  if (action !== 'approve' && action !== 'reject') return safeJson(res, 400, { error: '操作不正确' });
  msg.status = action === 'approve' ? 'approved' : 'rejected';
  msg.reviewedAt = nowMs();
  saveDb();
  res.json({ ok: true, message: msg });
});

app.get('/api/review/stats', requireAdmin, (req, res) => {
  const count = (status) => db.posts.filter((p) => p.status === status).length;
  res.json({
    posts: { total: db.posts.length, pending: count('pending'), approved: count('approved'), rejected: count('rejected') },
    messages: {
      total: db.messages.length,
      pending: db.messages.filter((m) => m.status === 'pending').length,
      approved: db.messages.filter((m) => m.status === 'approved').length,
    },
    members: { total: members.length, withQQ: members.filter((m) => m.qq).length, manualBindings: Object.keys(db.bindings).length },
    tributes: db.tributes,
  });
});

app.get('/api/review/members', requireAdmin, (req, res) => {
  res.json({
    members: members.map((m) => ({
      name: m.name,
      role: m.role,
      groups: m.groups,
      id: m.id,
      qq: m.qq || '',
      qqMasked: maskQQ(m.qq),
      boundQQ: Object.keys(db.bindings).find((qq) => db.bindings[qq] === m.name) || '',
    })),
    bindings: db.bindings,
  });
});

app.post('/api/review/bindings', requireAdmin, (req, res) => {
  const qq = String(req.body?.qq || '').trim();
  const memberName = String(req.body?.memberName || '').trim();
  if (!/^\d{5,12}$/.test(qq)) return safeJson(res, 400, { error: 'QQ 号格式不正确' });
  if (!memberByName.has(memberName)) return safeJson(res, 404, { error: '成员不存在' });
  db.bindings[qq] = memberName;
  saveDb();
  res.json({ ok: true, bindings: db.bindings });
});

app.delete('/api/review/bindings/:qq', requireAdmin, (req, res) => {
  delete db.bindings[String(req.params.qq)];
  saveDb();
  res.json({ ok: true, bindings: db.bindings });
});

/* ------------------------------------------------------------------ */
/* 静态站点                                                            */
/* ------------------------------------------------------------------ */

app.use(express.static(config.ROOT, { extensions: ['html'], maxAge: 0, index: 'index.html' }));

app.use((req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: '接口不存在' });
  res.status(404).sendFile(path.join(config.ROOT, '404.html'), (err) => {
    if (err) res.status(404).send('Not Found');
  });
});

/* ------------------------------------------------------------------ */
/* 启动                                                                */
/* ------------------------------------------------------------------ */

let server = null;

function start() {
  server = app.listen(config.PORT, config.HOST, () => {
    console.log(`[acns] 国家公祭日版已启动: http://127.0.0.1:${config.PORT}/`);
    console.log(`[acns] 审核站: http://127.0.0.1:${config.PORT}/review/`);
    console.log(`[acns] 邮件模式: ${config.MAIL_MODE}`);
  });
  server.on('error', (err) => {
    console.error('[acns] 启动失败:', err.message);
    process.exitCode = 1;
  });
}

if (require.main === module) start();

module.exports = { app, start, writeAdminKeyFile, ensureAdmin, config };
