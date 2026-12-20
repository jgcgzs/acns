'use strict';

/**
 * 极光创工作室官网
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

const CATEGORIES = ['工作室动态', '地图开发', '建筑教程', '玩法设计', '成员访谈', '活动记录'];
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
  users: {},
  whitelist: {},
  hidden: [],
  memberOverrides: {},
  nextPostId: 1,
  nextMessageId: 1,
  notifications: [],
  mailQueue: [],
  nextNotificationId: 1,
  nextMailId: 1,
  likes: {},
  postStats: {},
  viewLog: {},
});

let db = loadJson(DB_FILE, defaultDb());
if (!db.posts) db.posts = [];
if (!db.messages) db.messages = [];
if (!db.sessions) db.sessions = {};
if (!db.bindings) db.bindings = {};
if (!db.tributes) db.tributes = { flower: 0, candle: 0, bell: 0 };
if (!db.users) db.users = {};
if (!db.whitelist) db.whitelist = {};
if (!Array.isArray(db.hidden)) db.hidden = [];
if (!db.memberOverrides) db.memberOverrides = {};
if (!db.emailBindings || typeof db.emailBindings !== 'object') db.emailBindings = {};
// 旧账号以 QQ 号为键，统一迁移为邮箱键
for (const [key, user] of Object.entries(db.users)) {
  if (!user || key.includes('@')) continue;
  const email = String(user.email || `${key}@qq.com`).toLowerCase();
  user.email = email;
  if (!user.qq) user.qq = key;
  db.users[email] = user;
  delete db.users[key];
}
if (!db.codes) db.codes = {};
if (!db.reviewCodes) db.reviewCodes = {};
if (!Number.isInteger(db.nextPostId)) db.nextPostId = 1;
if (!Number.isInteger(db.nextMessageId)) db.nextMessageId = 1;
if (!Array.isArray(db.notifications)) db.notifications = [];
if (!Array.isArray(db.mailQueue)) db.mailQueue = [];
if (!Number.isInteger(db.nextNotificationId)) db.nextNotificationId = 1;
if (!Number.isInteger(db.nextMailId)) db.nextMailId = 1;
if (!db.likes || typeof db.likes !== 'object') db.likes = {};
if (!db.postStats || typeof db.postStats !== 'object') db.postStats = {};
if (!db.viewLog || typeof db.viewLog !== 'object') db.viewLog = {};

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
for (const member of members) {
  const override = db.memberOverrides[member.name];
  if (override && typeof override === 'object') Object.assign(member, override);
  if (!member.email) member.email = member.qq ? `${member.qq}@qq.com` : '';
}
const memberByName = new Map(members.map((m) => [m.name, m]));

function memberIdInUse(id, exceptName) {
  const value = String(id || '').trim();
  return Boolean(value) && members.some((m) => m.name !== exceptName && String(m.id || '').trim() === value);
}

function normalizeMemberAvatar(req, input) {
  const value = String(input || '').trim();
  if (!value) return '';
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(value)) {
    const saved = saveCover(value);
    return absoluteUploads(req, saved);
  }
  if (value.startsWith('/uploads/')) return absoluteUploads(req, value);
  if (/^\d{5,12}$/.test(value) || /^https?:\/\//i.test(value)) return value.slice(0, 1000);
  throw new Error('头像仅支持 QQ 号、图片链接或上传图片');
}

function seedWhitelist() {
  if (Object.keys(db.whitelist).length) return;
  const officers = members.filter((m) => m.qq && /(室长|副室长|管理组|官网负责人|管理层)/.test(String(m.role || '')));
  for (const member of officers) {
    const email = String(member.email || `${member.qq}@qq.com`).toLowerCase();
    db.whitelist[email] = {
      email,
      name: member.name,
      role: member.role || '管理层',
      memberName: member.name,
      active: true,
      createdAt: nowMs(),
    };
  }
  const bootstrap = String(process.env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
  if (/^\d{5,12}@qq\.com$/.test(bootstrap) && !db.whitelist[bootstrap]) {
    db.whitelist[bootstrap] = { email: bootstrap, name: '初始管理员', role: '管理员', memberName: '', active: true, createdAt: nowMs() };
  }
  if (Object.keys(db.whitelist).length) {
    saveDb();
    console.log(`[admin] 已初始化白名单 ${Object.keys(db.whitelist).length} 人`);
  }
}
seedWhitelist();

function writeJsonAtomic(file, value) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}

function issueMemberName(issue) {
  return String(issue?.title || '').split('-')[0].trim();
}

function buildMemberBody(member) {
  const groups = Array.isArray(member.groups) ? member.groups.join('，') : String(member.groups || '');
  return [
    `组别：${groups}`,
    `迷你号：${member.minid || ''}`,
    `编号：${member.id || ''}`,
    `入室时间：${member.joinDate || ''}`,
    `头像：${member.avatar || ''}`,
    `绑定邮箱：${member.email || ''}`,
    `简介：${member.bio || ''}`,
  ].join('\n');
}

function persistMembers() {
  writeJsonAtomic(MEMBERS_FILE, { generatedAt: new Date().toISOString(), source: 'server', members });
  writeJsonAtomic(CONTENT_FILE, {
    generatedAt: new Date().toISOString(),
    repo: 'jgcgzs/acns',
    members: content.members,
    maps: content.maps,
    blogs: content.blogs,
  });
}

function syncMemberIssue(member) {
  let issue = content.members.find((item) => issueMemberName(item) === member.name);
  if (!issue) {
    const maxNumber = content.members.reduce((max, item) => Math.max(max, Number(item.number) || 0), 0);
    issue = {
      number: maxNumber + 1,
      title: `${member.name} - ${member.role || ''}`,
      body: buildMemberBody(member),
      user: { login: 'admin', avatar_url: '' },
      created_at: new Date().toISOString(),
      labels: [{ name: 'member' }],
    };
    content.members.unshift(issue);
  } else {
    issue.title = `${member.name} - ${member.role || ''}`;
    issue.body = buildMemberBody(member);
  }
}

function publicAdminMember(member) {
  return {
    name: member.name,
    role: member.role || '',
    groups: member.groups || [],
    id: member.id || '',
    qq: member.qq || '',
    qqMasked: member.qq ? maskQQ(member.qq) : '',
    email: member.email || '',
    minid: member.minid || '',
    joinDate: member.joinDate || '',
    avatar: member.avatar || '',
    bio: member.bio || '',
    boundUsers: Object.values(db.users).filter((u) => u.memberName === member.name).map((u) => u.qq),
  };
}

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
      '极光创工作室',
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

// 管理员密钥已停用；审核站改为白名单 QQ 邮箱验证码登录。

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

function issueSession(kind, payload, ttlSeconds) {
  const token = crypto.randomBytes(32).toString('base64url');
  const hash = sha256(token);
  const data = typeof payload === 'string' ? { member: payload } : { ...(payload || {}) };
  db.sessions[hash] = {
    kind,
    ...data,
    createdAt: nowMs(),
    expiresAt: nowMs() + ttlSeconds * 1000,
    ip: '',
  };
  saveDb();
  return { token, hash, ttlSeconds };
}

function displayUserName(email, member) {
  const local = String(email || '').split('@')[0];
  return (member && member.name) || `用户${local.slice(-4)}`;
}

function getOrCreateUser(email, member) {
  const key = String(email || '').trim().toLowerCase();
  const qq = /^\d{5,12}@qq\.com$/.test(key) ? key.split('@')[0] : '';
  let user = db.users[key];
  if (!user) {
    user = {
      email: key,
      qq,
      name: displayUserName(key, member),
      role: member ? 'member' : 'user',
      memberName: member ? member.name : '',
      status: 'active',
      createdAt: nowMs(),
      lastLogin: 0,
    };
    db.users[key] = user;
  }
  user.email = key;
  if (qq) user.qq = qq;
  user.lastLogin = nowMs();
  if (user.forceUser) {
    saveDb();
    return user;
  }
  if (member && user.status !== 'blocked') {
    user.memberName = member.name;
    user.role = 'member';
    if (!user.name || /^用户\d{4}$/.test(user.name)) user.name = member.name;
  }
  saveDb();
  return user;
}

function publicUser(user) {
  return {
    id: user.email,
    qq: user.qq || '',
    qqMasked: user.qq ? maskQQ(user.qq) : '',
    email: user.email,
    emailMasked: String(user.email || '').replace(/^(.{2}).+(@.*)$/, '$1****$2'),
    name: user.name,
    role: user.role,
    memberName: user.memberName || '',
    status: user.status,
    createdAt: user.createdAt,
    lastLogin: user.lastLogin || 0,
    profile: {
      name: (user.profile && user.profile.name) || user.name || '',
      bio: (user.profile && user.profile.bio) || '',
      tagline: (user.profile && user.profile.tagline) || '',
      avatar: (user.profile && user.profile.avatar) || '',
    },
    hasProfile: Boolean(user.profile && user.profile.updatedAt),
  };
}

function readSession(req, kind) {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim() || parseCookies(req)[kind === 'review' ? 'acns_review' : 'acns_session'];
  if (!token) return null;
  const hash = sha256(token);
  const session = db.sessions[hash];
  if (!session || session.expiresAt <= nowMs() || session.kind !== kind) return null;
  return { ...session, hash, token };
}

const officialAuthCache = new Map();

async function verifyOfficialToken(token) {
  const key = sha256(token);
  const cached = officialAuthCache.get(key);
  if (cached && cached.expiresAt > nowMs()) return cached.user;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch('https://api.stsge.cn/api/auth/me', {
      headers: {
        Accept: 'application/json',
        'X-Client-Mode': 'native',
        Authorization: 'Bearer ' + token,
      },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (!res.ok) return null;
    const data = await res.json();
    const info = data && data.user;
    if (!info || !info.email) return null;
    const user = {
      email: String(info.email).toLowerCase(),
      officialId: info.id || '',
      nickname: info.nickname || '',
      role: info.role || '',
    };
    officialAuthCache.set(key, { user, expiresAt: nowMs() + 5 * 60 * 1000 });
    return user;
  } catch (err) {
    console.warn('[auth] 官方接口验证失败:', err.message);
    return null;
  }
}

async function requireUser(req, res, next) {
  const session = readSession(req, 'member');
  if (session) {
    const email = String(session.email || (session.qq ? `${session.qq}@qq.com` : '')).toLowerCase();
    let user = email ? db.users[email] : null;
    if (!user && session.member) {
      const member = memberByName.get(session.member);
      if (member) user = getOrCreateUser(member.email || `${member.qq}@qq.com`, member);
    }
    if (user) {
      if (user.status === 'blocked') return res.status(403).json({ error: '账号已被拉黑，无法访问网站' });
      req.session = session;
      req.user = user;
      req.member = user.memberName ? memberByName.get(user.memberName) || null : null;
      return next();
    }
  }
  // 官方 api.stsge.cn 登录态：用 /api/auth/me 验证后映射到本地成员档案
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (token) {
    const official = await verifyOfficialToken(token);
    if (official) {
      const hit = resolveMemberByEmail(official.email);
      const user = getOrCreateUser(official.email, hit ? hit.member : null);
      if (user.status === 'blocked') return res.status(403).json({ error: '账号已被拉黑，无法访问网站' });
      if (user.name && /^用户/.test(user.name) && official.nickname) user.name = official.nickname;
      req.session = { email: official.email, member: user.memberName || null, token };
      req.user = user;
      req.member = user.memberName ? memberByName.get(user.memberName) || null : null;
      return next();
    }
    return res.status(401).json({ error: '登录已过期，请重新登录' });
  }
  return res.status(401).json({ error: '请先登录' });
}

async function viewerEmailOf(req) {
  const session = readSession(req, 'member');
  if (session) {
    return String(session.email || (session.qq ? `${session.qq}@qq.com` : '')).toLowerCase();
  }
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return '';
  const official = await verifyOfficialToken(token);
  return official ? String(official.email || '').toLowerCase() : '';
}

function requireAdmin(req, res, next) {
  const session = readSession(req, 'review');
  if (!session) return res.status(401).json({ error: '请先登录审核站' });
  const entry = session.email ? db.whitelist[session.email] : null;
  if (!entry || !entry.active) return res.status(403).json({ error: '白名单权限已失效' });
  req.session = session;
  req.admin = entry;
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

function resolveMemberByEmail(email) {
  const key = String(email || '').trim().toLowerCase();
  if (!key) return null;
  const boundName = db.emailBindings[key];
  if (boundName && memberByName.has(boundName)) return { member: memberByName.get(boundName), via: 'email-binding' };
  const byEmail = members.find((m) => String(m.email || '').toLowerCase() === key);
  if (byEmail) return { member: byEmail, via: 'email' };
  if (/^\d{5,12}@qq\.com$/.test(key)) return resolveMemberByQQ(key.split('@')[0]);
  return null;
}

function safeJson(res, status, body) {
  if (status === 429) res.set('Retry-After', '5');
  if (status >= 500) body = { ...body, error: body?.error || '服务器繁忙，请稍后重试' };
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
    subject: '【极光创工作室】登录验证码',
    text: `你的登录验证码是 ${code}，10 分钟内有效。\n\n极光创工作室`,
    html: `<div style="background:#0b0b0c;color:#e8e4da;padding:28px;font-family:-apple-system,'Microsoft YaHei',sans-serif;">
      <div style="max-width:520px;margin:0 auto;border:1px solid #2a2a2d;padding:28px;">
        <div style="font-size:12px;letter-spacing:3px;color:#8f8b82;">极光创工作室</div>
        <h2 style="font-weight:500;letter-spacing:2px;margin:18px 0 10px;">登录验证码</h2>
        <p style="color:#b9b4a9;font-size:14px;">你正在登录极光创工作室，请输入以下验证码：</p>
        <div style="font-size:34px;letter-spacing:10px;color:#fff;margin:22px 0;border-top:1px solid #2a2a2d;border-bottom:1px solid #2a2a2d;padding:18px 0;text-align:center;">${code}</div>
        <p style="color:#7d7970;font-size:12px;line-height:1.8;">验证码 10 分钟内有效。若非本人操作，请忽略本邮件。<br>铭记历史，缅怀先烈，珍爱和平，开创未来。</p>
      </div>
    </div>`,
  });
  return { mode: 'smtp' };
}

/* ------------------------------------------------------------------ */
/* 审核通知邮件                                                        */
/* ------------------------------------------------------------------ */

let mailWorker = null;

function mailEsc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function siteBaseUrl() {
  return String(config.REVIEW_URL || 'https://jgcgzs.github.io/acns/review/').replace(/\/review\/?$/i, '');
}

function mailLayout(title, bodyHtml, linkUrl, linkText) {
  return `<div style="background:#f4f0e8;padding:28px;font-family:-apple-system,'Microsoft YaHei',sans-serif;color:#2b2620;">
  <div style="max-width:560px;margin:0 auto;background:#fffdf8;border:1px solid #e6d8bc;border-radius:12px;padding:28px;">
    <div style="font-size:12px;letter-spacing:3px;color:#9a1b2d;">极光创工作室 · 内容审核</div>
    <h2 style="font-weight:700;font-size:22px;margin:16px 0 14px;color:#3a1717;">${mailEsc(title)}</h2>
    <div style="font-size:14px;line-height:1.9;color:#5f4d45;">${bodyHtml}</div>
    ${linkUrl ? `<div style="margin-top:22px;"><a href="${mailEsc(linkUrl)}" style="display:inline-block;background:#9a1b2d;color:#fff8e8;text-decoration:none;padding:10px 22px;border-radius:999px;font-weight:700;">${mailEsc(linkText || '前往审核后台')}</a></div>` : ''}
    <p style="margin-top:22px;font-size:12px;color:#a69688;">本邮件由极光创工作室官网审核系统自动发送，请勿直接回复。</p>
  </div>
</div>`;
}

async function sendMailJob(job) {
  if (config.MAIL_MODE === 'memory' || config.IS_TEST) {
    console.log(`[mail:notify:memory] ${job.to} -> ${job.subject}`);
    return { mode: 'memory' };
  }
  if (!transporter) throw new Error('邮件服务未配置，请联系管理员');
  await transporter.sendMail({
    from: config.SMTP.from,
    to: job.to,
    subject: job.subject,
    text: job.text,
    html: job.html,
  });
  return { mode: 'smtp' };
}

async function processMailQueue() {
  if (mailWorker) return mailWorker;
  const worker = (async () => {
    try {
      const now = nowMs();
      const jobs = db.mailQueue
        .filter((j) => j.status === 'pending' && (j.nextAttempt || 0) <= now)
        .slice(0, 12);
      for (const job of jobs) {
        job.attempts = (job.attempts || 0) + 1;
        try {
          await sendMailJob(job);
          job.status = 'sent';
          job.sentAt = nowMs();
          delete job.lastError;
        } catch (err) {
          job.lastError = String(err && err.message ? err.message : err).slice(0, 300);
          job.nextAttempt = nowMs() + Math.min(30 * 60 * 1000, (2 ** job.attempts) * 60 * 1000);
          if (job.attempts >= 5) job.status = 'failed';
        }
        saveDb();
      }
      // 清理较早的已发送/失败记录，避免数据文件无限增长
      if (db.mailQueue.length > 400) {
        const keep = db.mailQueue.filter((j) => j.status === 'pending');
        const recent = db.mailQueue.filter((j) => j.status !== 'pending').slice(-200);
        db.mailQueue = keep.concat(recent).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
        saveDb();
      }
    } finally { /* 由外层 finally 清理，避免空队列时同步完成又被赋值为永久 Promise */ }
  })();
  mailWorker = worker;
  worker.then(
    () => { if (mailWorker === worker) mailWorker = null; },
    () => { if (mailWorker === worker) mailWorker = null; }
  );
  return worker;
}

function enqueueMail({ to, subject, text, html, type, postId, adminEmail }) {
  const email = String(to || '').trim().toLowerCase();
  if (!email) return null;
  const job = {
    id: db.nextMailId++,
    to: email,
    subject: String(subject || '').slice(0, 160),
    text: String(text || '').slice(0, 8000),
    html: String(html || '').slice(0, 16000),
    type: type || 'review',
    postId: postId || null,
    adminEmail: adminEmail || '',
    status: 'pending',
    attempts: 0,
    createdAt: nowMs(),
    nextAttempt: nowMs(),
  };
  db.mailQueue.push(job);
  saveDb();
  processMailQueue().catch((err) => console.warn('[mail] 队列处理失败:', err.message));
  return job;
}

function adminRecipients(excludeEmail) {
  const exclude = String(excludeEmail || '').toLowerCase();
  return Object.values(db.whitelist || {}).filter((w) =>
    w && w.active && w.email && w.email.toLowerCase() !== exclude && w.notify !== false
  );
}

function addUserNotification(email, { type, title, body, postId }) {
  const key = String(email || '').trim().toLowerCase();
  if (!key) return null;
  const item = {
    id: db.nextNotificationId++,
    userEmail: key,
    type: type || 'review',
    title: String(title || '').slice(0, 160),
    body: String(body || '').slice(0, 1000),
    postId: postId || null,
    readAt: null,
    createdAt: nowMs(),
  };
  db.notifications.push(item);
  if (db.notifications.length > 1000) db.notifications.splice(0, db.notifications.length - 1000);
  saveDb();
  return item;
}

const POST_KIND_LABEL = { dynamic: '动态', work: '作品', map: '地图' };
const REVIEW_ACTION_LABEL = { approve: '已通过', reject: '已驳回', remove: '已下架', restore: '已恢复上架', withdraw: '作者已撤回' };

function notifyAdminsNewPost(post, opts) {
  opts = opts || {};
  const recipients = adminRecipients();
  if (!recipients.length) return;
  const kindLabel = POST_KIND_LABEL[post.kind] || post.kind;
  const subject = `【极光创工作室】${opts.updated ? '待审核内容已更新' : '新内容待审核'} #${post.id}：${post.title}`;
  const preview = String(post.content || '').slice(0, 160);
  const adminUrl = String(config.REVIEW_URL || 'https://jgcgzs.github.io/acns/review/');
  const text = `极光创工作室审核通知\n\n内容 #${post.id}：${post.title}\n类型：${kindLabel} / ${post.category || ''}\n作者：${post.author || ''}\n当前状态：待审核\n${preview ? '\n内容摘要：' + preview + '\n' : ''}\n请前往审核后台处理：${adminUrl}\n\n该内容已被锁定在待审核队列，审核后系统会再次通过邮件同步状态。`;
  const html = mailLayout(opts.updated ? '待审核内容已更新' : '有新的内容等待审核', `
    <p><strong>#${post.id} ${mailEsc(post.title)}</strong></p>
    <p>类型：${mailEsc(kindLabel)} · ${mailEsc(post.category || '')}<br>作者：${mailEsc(post.author || '')}</p>
    ${preview ? `<p style="background:#fbf4e8;padding:12px;border-radius:8px;">${mailEsc(preview)}</p>` : ''}
    <p>请前往审核后台查看并处理。处理完成后，系统会把审核状态发送给投稿人和其他管理员。</p>`, adminUrl, '打开审核后台');
  for (const w of recipients) {
    enqueueMail({ to: w.email, subject, text, html, type: 'new-post', postId: post.id });
  }
}

function notifyReviewStatusChange(post, action, admin, note) {
  const label = REVIEW_ACTION_LABEL[action] || '审核状态更新';
  const adminName = (admin && admin.name) || '管理员';
  const adminEmail = (admin && admin.email) || '';
  const adminUrl = String(config.REVIEW_URL || 'https://jgcgzs.github.io/acns/review/');
  const creatorUrl = siteBaseUrl() + '/creator/';
  const noteText = note ? `\n审核备注：${note}` : '';

  // 发给其他白名单管理员，避免他们再点进已经处理完的待审核列表
  const otherAdmins = adminRecipients(adminEmail);
  if (otherAdmins.length) {
    const subject = `【极光创工作室】审核状态更新 #${post.id}：${post.title} ${label}`;
    const text = `极光创工作室审核状态同步\n\n内容 #${post.id}：${post.title}\n处理人：${adminName}\n处理结果：${label}${noteText}\n\n该内容已经由 ${adminName} 处理，请无需重复审核。\n审核后台：${adminUrl}`;
    const html = mailLayout('审核状态已更新', `
      <p><strong>#${post.id} ${mailEsc(post.title)}</strong></p>
      <p>处理人：${mailEsc(adminName)}<br>处理结果：<strong>${mailEsc(label)}</strong>${note ? `<br>审核备注：${mailEsc(note)}` : ''}</p>
      <p style="background:#fbf4e8;padding:12px;border-radius:8px;">该内容已经由 ${mailEsc(adminName)} 处理，您无需重复审核。此邮件用于同步审核队列，避免出现打开后为空的误会。</p>`, adminUrl, '查看审核后台');
    for (const w of otherAdmins) {
      enqueueMail({ to: w.email, subject, text, html, type: 'review-status-admin', postId: post.id, adminEmail });
    }
  }

  // 发给投稿人，告知审核状态和备注
  if (post.authorEmail) {
    const subject = `【极光创工作室】审核结果：${post.title}（${label}）`;
    const text = `极光创工作室审核结果\n\n你的内容《${post.title}》审核结果：${label}${noteText}\n\n查看创作中心：${creatorUrl}`;
    const html = mailLayout('你的内容审核结果', `
      <p>你的内容<strong>《${mailEsc(post.title)}》</strong>已由管理员处理。</p>
      <p>审核结果：<strong>${mailEsc(label)}</strong>${note ? `<br>审核备注：${mailEsc(note)}` : ''}</p>
      <p>你可以前往创作中心查看审核状态、修改内容或重新提交。</p>`, creatorUrl, '进入创作中心');
    enqueueMail({ to: post.authorEmail, subject, text, html, type: 'review-status-user', postId: post.id });
    addUserNotification(post.authorEmail, {
      type: 'review-status',
      title: `《${post.title}》${label}`,
      body: `${adminName} 处理了你的内容。${note ? '审核备注：' + note : ''}`,
      postId: post.id,
    });
  }
}

function notifyAdminsNewMessage(msg) {
  const recipients = adminRecipients();
  if (!recipients.length) return;
  const adminUrl = String(config.REVIEW_URL || 'https://jgcgzs.github.io/acns/review/');
  const subject = `【极光创工作室】新留言待审核：${msg.name || '匿名'}`;
  const text = `极光创工作室留言审核通知\n\n留言 #${msg.id}：${msg.name || '匿名'}\n内容：${msg.content}\n\n请前往审核后台处理：${adminUrl}`;
  const html = mailLayout('有新的留言等待审核', `
    <p><strong>#${msg.id} ${mailEsc(msg.name || '匿名')}</strong></p>
    <p style="background:#fbf4e8;padding:12px;border-radius:8px;">${mailEsc(msg.content)}</p>
    <p>请前往审核后台的“留言管理”处理。</p>`, adminUrl, '打开审核后台');
  for (const w of recipients) enqueueMail({ to: w.email, subject, text, html, type: 'new-message' });
}

function notifyMessageStatusChange(msg, action, admin) {
  const recipients = adminRecipients((admin && admin.email) || '');
  if (!recipients.length) return;
  const label = action === 'approve' ? '已通过' : '已驳回';
  const adminUrl = String(config.REVIEW_URL || 'https://jgcgzs.github.io/acns/review/');
  const subject = `【极光创工作室】留言审核状态：#${msg.id} ${label}`;
  const text = `留言 #${msg.id}（${msg.name || '匿名'}）已由 ${admin.name || '管理员'} 处理：${label}。\n内容：${msg.content}\n审核后台：${adminUrl}`;
  const html = mailLayout('留言审核状态已更新', `<p>留言 #${msg.id}（${mailEsc(msg.name || '匿名')}）已由 ${mailEsc(admin.name || '管理员')} 处理：<strong>${label}</strong>。</p>`, adminUrl, '查看审核后台');
  for (const w of recipients) enqueueMail({ to: w.email, subject, text, html, type: 'message-status', adminEmail: admin.email });
}

setInterval(() => {
  processMailQueue().catch((err) => console.warn('[mail] 定时处理失败:', err.message));
}, 30 * 1000);
processMailQueue().catch((err) => console.warn('[mail] 启动处理失败:', err.message));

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
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Client-Mode');
    res.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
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
  res.json({ ok: true, site: 'acns', edition: 'standard', time: new Date().toISOString() });
});

app.get('/api/config', (req, res) => {
  res.json({
    site: config.SITE_NAME,
    edition: '标准版',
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

function canonicalType(type) {
  if (type === 'maps' || type === 'map') return 'maps';
  if (type === 'blogs' || type === 'blog') return 'blogs';
  if (type === 'members' || type === 'member') return 'members';
  return '';
}

function isHidden(type, number) {
  const t = canonicalType(type);
  return db.hidden.some((h) => h.type === t && Number(h.number) === Number(number));
}

app.get('/api/issues/:type', (req, res) => {
  const type = canonicalType(String(req.params.type));
  const list = contentList(type);
  if (!list) return safeJson(res, 404, { error: '数据类型不存在' });
  res.set('Cache-Control', 'public, max-age=30');
  res.json(list.filter((item) => !isHidden(type, item.number)));
});

app.get('/api/issues/:type/:number', (req, res) => {
  const type = canonicalType(String(req.params.type));
  const list = contentList(type);
  if (!list) return safeJson(res, 404, { error: '数据类型不存在' });
  const number = Number.parseInt(req.params.number, 10);
  const issue = list.find((item) => Number(item.number) === number);
  if (!issue || isHidden(type, number)) return safeJson(res, 404, { error: '记录不存在或已下架' });
  res.set('Cache-Control', 'public, max-age=30');
  res.json(issue);
});

/* ------------------------------------------------------------------ */
/* 登录                                                                */
/* ------------------------------------------------------------------ */

app.post('/api/auth/send-code', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const ip = clientIp(req);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) return safeJson(res, 400, { error: '请填写正确的邮箱地址' });
  const existing = db.users[email];
  if (existing && existing.status === 'blocked') return safeJson(res, 403, { error: '账号已被拉黑，无法访问网站' });
  if (!rateLimit('send:ip:' + ip, 10, 60 * 60 * 1000)) return safeJson(res, 429, { error: '操作过于频繁，请稍后再试' });
  if (!rateLimit('send:email:' + email, 5, 60 * 60 * 1000)) return safeJson(res, 429, { error: '该邮箱验证码发送过于频繁' });
  if (!rateLimit('send:cold:' + email, 1, 60 * 1000)) return safeJson(res, 429, { error: '请 60 秒后再获取验证码' });

  const hit = resolveMemberByEmail(email);

  const code = String(crypto.randomInt(100000, 1000000));
  memoryCodes.set(email, code);
  db.codes[email] = {
    hash: sha256('member:' + email + ':' + code + ':' + config.SESSION_SECRET),
    expiresAt: nowMs() + config.CODE_TTL_SECONDS * 1000,
    attempts: 0,
    ip,
  };
  saveDb();

  try {
    await sendCodeMail(email, code);
    const body = {
      ok: true,
      expiresIn: config.CODE_TTL_SECONDS,
      memberName: hit ? hit.member.name : '',
      emailMasked: email.replace(/^(.{2}).+(@.*)$/, '$1****$2'),
      newUser: !existing,
    };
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
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) return safeJson(res, 400, { error: '邮箱格式不正确' });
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

  const expected = sha256('member:' + email + ':' + code + ':' + config.SESSION_SECRET);
  if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(record.hash))) {
    record.attempts += 1;
    saveDb();
    return safeJson(res, 400, { error: '验证码不正确' });
  }

  const hit = resolveMemberByEmail(email);
  const user = getOrCreateUser(email, hit ? hit.member : null);
  if (user.status === 'blocked') return safeJson(res, 403, { error: '账号已被拉黑，无法访问网站' });

  delete db.codes[email];
  const ttl = config.SESSION_DAYS * 24 * 60 * 60;
  const session = issueSession('member', { email, qq: user.qq || '', member: user.memberName || null, name: user.name }, ttl);
  db.sessions[session.hash].ip = ip;
  saveDb();
  setSessionCookie(res, 'acns_session', session.token, ttl);
  const member = user.memberName ? memberByName.get(user.memberName) : null;

  return safeJson(res, 200, {
    ok: true,
    token: session.token,
    user: publicUser(user),
    member: member ? publicMember(member) : null,
    via: hit ? hit.via : 'user',
    isAdmin: Boolean(db.whitelist[email] && db.whitelist[email].active),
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

app.get('/api/me', requireUser, (req, res) => {
  const member = req.member;
  const user = req.user;
  const myPosts = db.posts.filter((p) => String(p.authorEmail || '').toLowerCase() === String(user.email).toLowerCase() || (user.qq && String(p.authorQQ) === String(user.qq)) || (member && p.author === member.name));
  const pending = myPosts.filter((p) => p.status === 'pending').length;
  const approved = myPosts.filter((p) => p.status === 'approved').length;
  const rejected = myPosts.filter((p) => p.status === 'rejected').length;
  const removed = myPosts.filter((p) => p.status === 'removed').length;
  const withdrawn = myPosts.filter((p) => p.status === 'withdrawn').length;
  const myNotifications = db.notifications
    .filter((n) => String(n.userEmail || '').toLowerCase() === String(user.email || '').toLowerCase())
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const tasks = member
    ? [
        { key: 'bind', label: '绑定成员档案', done: true, note: `已通过 QQ ${member.qq ? maskQQ(member.qq) : user.qqMasked} 锁定` },
        { key: 'profile', label: '完善档案信息', done: Boolean(member.bio && member.avatar), note: member.bio ? '简介已填写' : '可在成员档案中补充简介' },
        { key: 'publish', label: '发布内容', done: approved > 0, note: approved > 0 ? `已发布 ${approved} 条` : '登录后可发布内容，审核通过后展示' },
      ]
    : [
        { key: 'bind', label: '绑定成员档案', done: false, note: '当前为普通用户，管理员可在后台转为成员' },
        { key: 'publish', label: '发布内容', done: approved > 0, note: approved > 0 ? `已发布 ${approved} 条` : '登录后可投稿，审核通过后展示' },
      ];
  const publicMe = publicUser(user);
  publicMe.profile.avatar = absoluteUploads(req, publicMe.profile.avatar);
  res.json({
    user: publicMe,
    member: member ? publicMember(member) : null,
    tasks,
    stats: { total: myPosts.length, pending, approved, rejected, removed, withdrawn },
    unread: myNotifications.filter((n) => !n.readAt).length,
    notifications: myNotifications.slice(0, 30),
    posts: myPosts.slice().sort((a, b) => b.createdAt - a.createdAt).map((p) => publicPost(p, true, req, req.user.email)),
  });
});

/* ------------------------------------------------------------------ */
/* 个人资料                                                            */
/* ------------------------------------------------------------------ */

app.post('/api/me/profile', requireUser, (req, res) => {
  const name = String(req.body?.name || '').trim();
  const bio = String(req.body?.bio || '').trim();
  const tagline = String(req.body?.tagline || '').trim();
  const avatarInput = String(req.body?.avatar || '').trim();
  if (name.length < 1 || name.length > 30) return safeJson(res, 400, { error: '昵称需为 1-30 个字' });
  if (bio.length > 200) return safeJson(res, 400, { error: '个人简介不能超过 200 个字' });
  if (tagline.length > 60) return safeJson(res, 400, { error: '个性签名不能超过 60 个字' });
  let avatar = '';
  if (avatarInput) {
    if (/^https?:\/\//i.test(avatarInput)) {
      avatar = avatarInput.slice(0, 1000);
    } else if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(avatarInput)) {
      try { avatar = saveCover(avatarInput); } catch (err) { return safeJson(res, 400, { error: err.message.replace(/封面/g, '头像') }); }
    } else if (avatarInput.startsWith('/uploads/')) {
      avatar = avatarInput.slice(0, 300);
    } else {
      return safeJson(res, 400, { error: '头像仅支持图片链接或本地上传' });
    }
  }
  req.user.profile = {
    name,
    bio,
    tagline,
    avatar,
    updatedAt: nowMs(),
  };
  req.user.name = name;
  saveDb();
  const publicMe = publicUser(req.user);
  publicMe.profile.avatar = absoluteUploads(req, publicMe.profile.avatar);
  res.json({ ok: true, user: publicMe, message: '个人资料已保存' });
});

/* 绑定成员可维护自己的档案；编号、姓名、QQ、邮箱仍由管理员统一维护 */
app.post('/api/me/member', requireUser, (req, res) => {
  const member = req.member;
  if (!member) return safeJson(res, 403, { error: '当前账号尚未绑定成员档案，请联系管理员绑定 QQ 或邮箱' });
  const body = req.body || {};
  const role = body.role !== undefined ? String(body.role).trim().slice(0, 40) : member.role || '';
  const groups = body.groups !== undefined
    ? (Array.isArray(body.groups) ? body.groups : String(body.groups).split(/[,，、\s]+/)).map((g) => String(g).trim()).filter(Boolean).slice(0, 20)
    : (member.groups || []);
  const minid = body.minid !== undefined ? String(body.minid).trim().slice(0, 80) : member.minid || '';
  const joinDate = body.joinDate !== undefined ? String(body.joinDate).trim().slice(0, 20) : member.joinDate || '';
  const bio = body.bio !== undefined ? String(body.bio).trim().slice(0, 500) : member.bio || '';
  let avatar = member.avatar || '';
  if (body.avatar !== undefined) {
    try { avatar = normalizeMemberAvatar(req, body.avatar); }
    catch (err) { return safeJson(res, 400, { error: err.message }); }
  }
  member.role = role;
  member.groups = groups;
  member.minid = minid;
  member.joinDate = joinDate;
  member.bio = bio;
  member.avatar = avatar;
  db.memberOverrides[member.name] = {
    role: member.role, groups: member.groups, qq: member.qq, email: member.email,
    id: member.id, minid: member.minid, joinDate: member.joinDate, avatar: member.avatar, bio: member.bio,
  };
  syncMemberIssue(member);
  saveDb();
  persistMembers();
  res.json({ ok: true, member: publicMember(member), message: '成员档案已保存' });
});

app.post('/api/me/notifications/read', requireUser, (req, res) => {
  const email = String(req.user.email || '').toLowerCase();
  let changed = 0;
  for (const n of db.notifications) {
    if (String(n.userEmail || '').toLowerCase() === email && !n.readAt) {
      n.readAt = nowMs();
      changed++;
    }
  }
  if (changed) saveDb();
  res.json({ ok: true, changed });
});

/* ------------------------------------------------------------------ */
/* 投稿                                                                */
/* ------------------------------------------------------------------ */

function requestOrigin(req) {
  if (!req) return '';
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = req.get('host') || '';
  const prefix = String(req.headers['x-acns-prefix'] || '').replace(/\/+$/, '');
  return host ? `${proto}://${host}${prefix}` : '';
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

function publicPost(post, includeContent, req, viewerEmail) {
  const likeMap = (db.likes && db.likes[post.id]) || {};
  const stats = (db.postStats && db.postStats[post.id]) || {};
  const out = {
    id: post.id,
    kind: post.kind,
    title: post.title,
    category: post.category,
    cover: absoluteUploads(req, post.cover || ''),
    link: post.link || '',
    meta: post.meta || {},
    status: post.status,
    author: post.author,
    authorQQ: maskQQ(post.authorQQ),
    createdAt: post.createdAt,
    reviewedAt: post.reviewedAt || null,
    reviewNote: post.reviewNote || '',
    likes: Object.keys(likeMap).length,
    views: Number(stats.views) || 0,
    plays: Number(stats.plays) || 0,
    liked: Boolean(viewerEmail && likeMap[String(viewerEmail).toLowerCase()]),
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

app.post('/api/posts', requireUser, (req, res) => {
  if (!rateLimit('post:' + req.user.qq, 6, 60 * 60 * 1000)) return safeJson(res, 429, { error: '投稿过于频繁，请稍后再试' });
  const kind = ['work', 'map'].includes(req.body?.kind) ? req.body.kind : 'dynamic';
  const title = String(req.body?.title || '').trim();
  const category = String(req.body?.category || '工作室动态').trim();
  const content = String(req.body?.content || '').trim();
  const link = String(req.body?.link || '').trim();
  const meta = {
    platform: String(req.body?.platform || '').slice(0, 20),
    mapType: String(req.body?.mapType || '').slice(0, 20),
    mapStatus: String(req.body?.mapStatus || '').slice(0, 20),
    tags: String(req.body?.tags || '').slice(0, 100),
  };
  if (title.length < 2 || title.length > 80) return safeJson(res, 400, { error: '标题需为 2-80 个字' });
  if (kind !== 'map' && !CATEGORIES.includes(category)) return safeJson(res, 400, { error: '分类不正确' });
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
    category: kind === 'map' ? '地图开发' : category,
    content,
    cover,
    link,
    meta,
    status: 'pending',
    author: req.member ? req.member.name : req.user.name,
    authorQQ: req.user.qq || '',
    authorEmail: req.user.email,
    createdAt: nowMs(),
    reviewedAt: null,
    reviewNote: '',
  };
  db.posts.push(post);
  saveDb();
  notifyAdminsNewPost(post);
  addUserNotification(req.user.email, {
    type: 'submitted',
    title: `《${post.title}》已提交审核`,
    body: '我们会尽快处理，审核结果会通过邮件和站内通知告诉你。',
    postId: post.id,
  });
  res.status(201).json({ ok: true, post: publicPost(post, true, req), message: '已提交审核，审核通过后展示' });
});

function ownsPost(user, post) {
  if (!user || !post) return false;
  const email = String(user.email || '').toLowerCase();
  return Boolean(
    (email && String(post.authorEmail || '').toLowerCase() === email) ||
    (user.memberName && post.author === user.memberName)
  );
}

app.post('/api/posts/:id/edit', requireUser, (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const post = db.posts.find((p) => p.id === id);
  if (!post) return safeJson(res, 404, { error: '内容不存在' });
  if (!ownsPost(req.user, post)) return safeJson(res, 403, { error: '只能编辑自己发布的内容' });
  if (!['pending', 'rejected', 'approved'].includes(post.status)) {
    return safeJson(res, 400, { error: '当前状态不可编辑，可重新提交审核' });
  }
  const title = String(req.body?.title || '').trim();
  const content = String(req.body?.content || '').trim();
  const category = post.kind === 'map' ? '地图开发' : String(req.body?.category || post.category || '工作室动态').trim();
  const link = String(req.body?.link ?? post.link ?? '').trim();
  if (title.length < 2 || title.length > 80) return safeJson(res, 400, { error: '标题需为 2-80 个字' });
  if (content.length < 3 || content.length > 5000) return safeJson(res, 400, { error: '正文需为 3-5000 个字' });
  if (post.kind !== 'map' && !CATEGORIES.includes(category)) return safeJson(res, 400, { error: '分类不正确' });
  if (link && !/^https?:\/\//i.test(link)) return safeJson(res, 400, { error: '作品链接必须以 http(s):// 开头' });
  let cover = post.cover || '';
  if (req.body?.cover !== undefined) {
    try { cover = saveCover(String(req.body.cover || '')); } catch (err) { return safeJson(res, 400, { error: err.message }); }
  }
  post.title = title;
  post.content = content;
  post.category = category;
  post.link = link;
  post.cover = cover;
  if (req.body?.meta && typeof req.body.meta === 'object') {
    post.meta = {
      ...(post.meta || {}),
      platform: String(req.body.meta.platform || '').slice(0, 20),
      mapType: String(req.body.meta.mapType || '').slice(0, 20),
      mapStatus: String(req.body.meta.mapStatus || '').slice(0, 20),
      tags: String(req.body.meta.tags || '').slice(0, 100),
    };
  }
  post.status = 'pending';
  post.reviewedAt = null;
  post.reviewedBy = '';
  post.reviewNote = '';
  post.updatedAt = nowMs();
  saveDb();
  notifyAdminsNewPost(post, { updated: true });
  addUserNotification(req.user.email, {
    type: 'submitted',
    title: `《${post.title}》已修改并重新提交审核`,
    body: '修改已保存，等待管理员审核。',
    postId: post.id,
  });
  res.json({ ok: true, post: publicPost(post, true, req), message: '修改已保存，已重新提交审核' });
});

app.post('/api/posts/:id/withdraw', requireUser, (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const post = db.posts.find((p) => p.id === id);
  if (!post) return safeJson(res, 404, { error: '内容不存在' });
  if (!ownsPost(req.user, post)) return safeJson(res, 403, { error: '只能撤回自己发布的内容' });
  if (post.status !== 'pending') return safeJson(res, 400, { error: '只有待审核内容可以撤回' });
  post.status = 'withdrawn';
  post.reviewedAt = nowMs();
  post.reviewedBy = '作者撤回';
  post.reviewNote = '作者主动撤回';
  saveDb();
  notifyReviewStatusChange(post, 'withdraw', { name: '内容作者', email: req.user.email }, '作者主动撤回');
  res.json({ ok: true, post: publicPost(post, true, req), message: '已撤回审核' });
});

app.post('/api/posts/:id/resubmit', requireUser, (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const post = db.posts.find((p) => p.id === id);
  if (!post) return safeJson(res, 404, { error: '内容不存在' });
  if (!ownsPost(req.user, post)) return safeJson(res, 403, { error: '只能操作自己发布的内容' });
  if (!['rejected', 'withdrawn'].includes(post.status)) return safeJson(res, 400, { error: '只有未通过或已撤回的内容可以重新提交' });
  post.status = 'pending';
  post.reviewedAt = null;
  post.reviewNote = '';
  post.updatedAt = nowMs();
  saveDb();
  notifyAdminsNewPost(post, { updated: true });
  res.json({ ok: true, post: publicPost(post, true, req), message: '已重新提交审核' });
});

app.get('/api/posts', (req, res) => {
  const kind = req.query.kind;
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 100);
  let list = db.posts.filter((p) => p.status === 'approved');
  if (kind === 'work' || kind === 'dynamic' || kind === 'map') list = list.filter((p) => p.kind === kind);
  list = list.sort((a, b) => b.createdAt - a.createdAt).slice(0, limit).map((p) => publicPost(p, false, req));
  res.json({ posts: list });
});

app.get('/api/posts/:id', async (req, res) => {
  const id = Number.parseInt(String(req.params.id).replace(/^local-/, ''), 10);
  if (!Number.isFinite(id)) return safeJson(res, 400, { error: '文章编号不正确' });
  const post = db.posts.find((p) => p.id === id);
  if (!post) return safeJson(res, 404, { error: '文章不存在' });
  const session = readSession(req, 'member');
  const admin = readSession(req, 'review');
  const sessionEmail = session ? String(session.email || (session.qq ? `${session.qq}@qq.com` : '')).toLowerCase() : '';
  if (post.status !== 'approved' && !admin && (!session || sessionEmail !== String(post.authorEmail || '').toLowerCase())) {
    return safeJson(res, 404, { error: '文章不存在或尚未通过审核' });
  }
  const viewer = await viewerEmailOf(req);
  res.json({ post: publicPost(post, true, req, viewer) });
});

app.post('/api/posts/:id/like', requireUser, (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const post = db.posts.find((p) => p.id === id);
  if (!post) return safeJson(res, 404, { error: '内容不存在' });
  if (post.status !== 'approved') return safeJson(res, 400, { error: '内容通过审核后才能点赞' });
  const email = String(req.user.email || '').toLowerCase();
  if (!db.likes[id]) db.likes[id] = {};
  const liked = Boolean(db.likes[id][email]);
  if (liked) delete db.likes[id][email];
  else db.likes[id][email] = nowMs();
  saveDb();
  res.json({ ok: true, liked: !liked, likes: Object.keys(db.likes[id]).length });
});

app.post('/api/posts/:id/view', (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const post = db.posts.find((p) => p.id === id);
  if (!post) return safeJson(res, 404, { error: '内容不存在' });
  if (post.status !== 'approved') return safeJson(res, 404, { error: '内容不存在或尚未通过审核' });
  if (!db.postStats[id]) db.postStats[id] = { views: 0, plays: 0 };
  const ua = String(req.headers['user-agent'] || '').slice(0, 120);
  const day = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const viewKey = `${id}:${clientIp(req)}:${sha256(ua).slice(0, 16)}:${day}`;
  let counted = false;
  if (!db.viewLog[viewKey]) {
    db.viewLog[viewKey] = nowMs();
    db.postStats[id].views = (Number(db.postStats[id].views) || 0) + 1;
    counted = true;
  }
  if (req.body && req.body.play === true) {
    db.postStats[id].plays = (Number(db.postStats[id].plays) || 0) + 1;
  }
  // 只保留最近约 2 万条浏览去重记录
  const logKeys = Object.keys(db.viewLog);
  if (logKeys.length > 20000) {
    logKeys.sort((a, b) => (db.viewLog[a] || 0) - (db.viewLog[b] || 0)).slice(0, logKeys.length - 20000).forEach((k) => delete db.viewLog[k]);
  }
  saveDb();
  res.json({ ok: true, counted, views: db.postStats[id].views || 0, plays: db.postStats[id].plays || 0, likes: Object.keys(db.likes[id] || {}).length });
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
  notifyAdminsNewMessage(msg);
  res.status(201).json({ ok: true, message: '留言已提交，审核通过后展示' });
});

/* ------------------------------------------------------------------ */
/* 审核站                                                              */
/* ------------------------------------------------------------------ */

app.post('/api/review/send-code', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const ip = clientIp(req);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) return safeJson(res, 400, { error: '请填写正确的邮箱地址' });
  if (!rateLimit('review-send:ip:' + ip, 10, 60 * 60 * 1000)) return safeJson(res, 429, { error: '操作过于频繁，请稍后再试' });
  if (!rateLimit('review-send:email:' + email, 5, 60 * 60 * 1000)) return safeJson(res, 429, { error: '该邮箱验证码发送过于频繁' });
  if (!rateLimit('review-send:cold:' + email, 1, 60 * 1000)) return safeJson(res, 429, { error: '请 60 秒后再获取验证码' });
  const entry = db.whitelist[email];
  if (!entry || !entry.active) return safeJson(res, 403, { error: '该邮箱不在管理员白名单中' });

  const code = String(crypto.randomInt(100000, 1000000));
  memoryCodes.set('review:' + email, code);
  db.reviewCodes[email] = {
    hash: sha256('review:' + email + ':' + code + ':' + config.SESSION_SECRET),
    expiresAt: nowMs() + config.CODE_TTL_SECONDS * 1000,
    attempts: 0,
    ip,
  };
  saveDb();
  try {
    await sendCodeMail(email, code);
    const body = { ok: true, expiresIn: config.CODE_TTL_SECONDS, name: entry.name, role: entry.role };
    if (config.IS_TEST) body.devCode = code;
    return safeJson(res, 200, body);
  } catch (err) {
    console.error('[mail] 管理员验证码发送失败:', err.message);
    return safeJson(res, 502, { error: '验证码邮件发送失败，请稍后重试' });
  }
});

app.post('/api/review/verify', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const code = String(req.body?.code || '').replace(/\s+/g, '');
  const ip = clientIp(req);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) return safeJson(res, 400, { error: '邮箱格式不正确' });
  if (!/^\d{6}$/.test(code)) return safeJson(res, 400, { error: '请输入 6 位验证码' });
  if (!rateLimit('review-verify:ip:' + ip, 30, 10 * 60 * 1000)) return safeJson(res, 429, { error: '尝试次数过多，请稍后再试' });
  const entry = db.whitelist[email];
  if (!entry || !entry.active) return safeJson(res, 403, { error: '该邮箱不在管理员白名单中' });
  const record = db.reviewCodes[email];
  if (!record) return safeJson(res, 400, { error: '请先获取验证码' });
  if (record.expiresAt <= nowMs()) {
    delete db.reviewCodes[email];
    saveDb();
    return safeJson(res, 400, { error: '验证码已过期，请重新获取' });
  }
  if (record.attempts >= 5) return safeJson(res, 429, { error: '验证码错误次数过多，请重新获取' });
  const expected = sha256('review:' + email + ':' + code + ':' + config.SESSION_SECRET);
  if (!crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(record.hash))) {
    record.attempts += 1;
    saveDb();
    return safeJson(res, 400, { error: '验证码不正确' });
  }
  delete db.reviewCodes[email];
  const ttl = config.ADMIN_SESSION_HOURS * 60 * 60;
  const session = issueSession('review', { email, name: entry.name, role: entry.role, memberName: entry.memberName || '' }, ttl);
  db.sessions[session.hash].ip = ip;
  saveDb();
  res.cookie('acns_review', session.token, {
    httpOnly: true,
    sameSite: 'none',
    secure: true,
    path: '/',
    maxAge: ttl * 1000,
  });
  res.json({ ok: true, token: session.token, name: entry.name, role: entry.role, email, expiresAt: nowMs() + ttl * 1000 });
});

app.post('/api/review/login', (req, res) => {
  safeJson(res, 410, { error: '管理员密钥已停用，请使用白名单 QQ 邮箱验证码登录' });
});

app.get('/api/review/me', requireAdmin, (req, res) => {
  res.json({ ok: true, name: req.admin.name, role: req.admin.role, email: req.admin.email, expiresAt: req.session.expiresAt });
});

app.post('/api/review/logout', (req, res) => {
  const session = readSession(req, 'review');
  if (session) {
    delete db.sessions[session.hash];
    saveDb();
  }
  res.clearCookie('acns_review', { path: '/' });
  res.json({ ok: true });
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
  if (action === 'approve' || action === 'reject') {
    post.status = action === 'approve' ? 'approved' : 'rejected';
    post.reviewNote = String(req.body?.note || '').slice(0, 300);
    post.reviewedAt = nowMs();
    post.reviewedBy = req.admin.name;
  } else if (action === 'remove') {
    post.status = 'removed';
    post.reviewNote = String(req.body?.note || '管理员下架').slice(0, 300);
    post.reviewedAt = nowMs();
    post.reviewedBy = req.admin.name;
  } else if (action === 'restore') {
    post.status = 'approved';
    post.reviewedAt = nowMs();
    post.reviewedBy = req.admin.name;
  } else if (action === 'edit') {
    if (req.body.title !== undefined) post.title = String(req.body.title).trim().slice(0, 80);
    if (req.body.category !== undefined) post.category = String(req.body.category).trim().slice(0, 30);
    if (req.body.content !== undefined) post.content = String(req.body.content).slice(0, 5000);
    if (req.body.cover !== undefined) {
      try { post.cover = saveCover(String(req.body.cover || '')); } catch (err) { return safeJson(res, 400, { error: err.message }); }
    }
    if (req.body.link !== undefined) post.link = String(req.body.link).trim().slice(0, 1000);
    if (req.body.meta && typeof req.body.meta === 'object') post.meta = { ...(post.meta || {}), ...req.body.meta };
    post.reviewedAt = nowMs();
    post.reviewedBy = req.admin.name;
  } else {
    return safeJson(res, 400, { error: '操作不正确' });
  }
  saveDb();
  if (['approve', 'reject', 'remove', 'restore'].includes(action)) {
    notifyReviewStatusChange(post, action, req.admin, post.reviewNote);
  }
  res.json({ ok: true, post: publicPost(post, true, req) });
});

/* ---------------- 用户管理 ---------------- */

app.get('/api/review/users', requireAdmin, (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const users = Object.values(db.users)
    .filter((u) => !q || String(u.qq).includes(q) || String(u.email).toLowerCase().includes(q) || String(u.name).toLowerCase().includes(q))
    .sort((a, b) => (b.lastLogin || 0) - (a.lastLogin || 0))
    .map((u) => ({ ...publicUser(u), member: u.memberName ? publicAdminMember(memberByName.get(u.memberName) || { name: u.memberName }) : null }));
  res.json({ users });
});

app.post('/api/review/users/:qq/block', requireAdmin, (req, res) => {
  const userKey = String(req.params.qq);
  const user = db.users[userKey];
  if (!user) return safeJson(res, 404, { error: '用户不存在' });
  user.status = req.body?.blocked === false ? 'active' : 'blocked';
  saveDb();
  res.json({ ok: true, user: publicUser(user) });
});

app.post('/api/review/users/:qq/role', requireAdmin, (req, res) => {
  const userKey = String(req.params.qq);
  const user = db.users[userKey];
  if (!user) return safeJson(res, 404, { error: '用户不存在' });
  const role = String(req.body?.role || '');
  if (role === 'member') {
    const memberName = String(req.body?.memberName || '').trim();
    const member = memberByName.get(memberName);
    if (!member) return safeJson(res, 404, { error: '成员档案不存在' });
    user.role = 'member';
    user.memberName = member.name;
    user.name = member.name;
    user.forceUser = false;
    if (user.qq) db.bindings[user.qq] = member.name;
    if (user.email) db.emailBindings[user.email] = member.name;
  } else if (role === 'user') {
    user.role = 'user';
    user.memberName = '';
    user.forceUser = true;
    if (user.qq) delete db.bindings[user.qq];
    if (user.email) delete db.emailBindings[user.email];
    if (/^用户/.test(user.name || '') || memberByName.has(user.name)) user.name = displayUserName(user.email, null);
  } else {
    return safeJson(res, 400, { error: '角色不正确' });
  }
  saveDb();
  res.json({ ok: true, user: publicUser(user) });
});

/* ---------------- 成员资料 ---------------- */

app.get('/api/review/members', requireAdmin, (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const list = members
    .filter((m) => !q || String(m.name).toLowerCase().includes(q) || String(m.id).includes(q) || String(m.qq).includes(q))
    .map(publicAdminMember);
  res.json({ members: list, bindings: db.bindings });
});

function updateMember(req, res, name) {
  const member = memberByName.get(name);
  if (!member) return safeJson(res, 404, { error: '成员不存在' });
  const body = req.body || {};
  if (body.id !== undefined) {
    const id = String(body.id).trim();
    if (id && !/^\d{10,12}$/.test(id)) return safeJson(res, 400, { error: '成员编号应为 10-12 位数字' });
    if (id && memberIdInUse(id, member.name)) return safeJson(res, 409, { error: '成员编号已被其他成员使用' });
    member.id = id;
  }
  if (body.qq !== undefined) {
    const qq = String(body.qq).trim();
    if (qq && !/^\d{5,12}$/.test(qq)) return safeJson(res, 400, { error: 'QQ 号应为 5-12 位数字' });
    const oldQQ = member.qq;
    member.qq = qq;
    if (oldQQ && oldQQ !== qq) delete db.bindings[oldQQ];
    if (qq) db.bindings[qq] = member.name;
  }
  if (body.role !== undefined) member.role = String(body.role).trim().slice(0, 40);
  if (body.groups !== undefined) {
    member.groups = Array.isArray(body.groups)
      ? body.groups.map((g) => String(g).trim()).filter(Boolean)
      : String(body.groups).split(/[,，、\s]+/).filter(Boolean);
  }
  if (body.email !== undefined) {
    const email = String(body.email).trim().toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return safeJson(res, 400, { error: '邮箱格式不正确' });
    const oldEmail = String(member.email || '').toLowerCase();
    member.email = email;
    if (oldEmail && oldEmail !== email) delete db.emailBindings[oldEmail];
    if (email) db.emailBindings[email] = member.name;
  }
  if (body.minid !== undefined) member.minid = String(body.minid).trim().slice(0, 80);
  if (body.joinDate !== undefined) member.joinDate = String(body.joinDate).trim().slice(0, 20);
  if (body.avatar !== undefined) {
    try { member.avatar = normalizeMemberAvatar(req, body.avatar); }
    catch (err) { return safeJson(res, 400, { error: err.message }); }
  }
  if (body.bio !== undefined) member.bio = String(body.bio).trim().slice(0, 500);

  db.memberOverrides[member.name] = {
    role: member.role,
    groups: member.groups,
    qq: member.qq,
    email: member.email,
    id: member.id,
    minid: member.minid,
    joinDate: member.joinDate,
    avatar: member.avatar,
    bio: member.bio,
  };
  syncMemberIssue(member);
  saveDb();
  persistMembers();
  const linkedUser = db.users[member.qq];
  if (linkedUser) {
    linkedUser.role = 'member';
    linkedUser.memberName = member.name;
    linkedUser.name = member.name;
    saveDb();
  }
  res.json({ ok: true, member: publicAdminMember(member) });
}

app.post('/api/review/members/:name', requireAdmin, (req, res) => {
  updateMember(req, res, String(req.params.name));
});

app.post('/api/review/member', requireAdmin, (req, res) => {
  updateMember(req, res, String(req.body?.name || ''));
});

app.post('/api/review/members', requireAdmin, (req, res) => {
  const body = req.body || {};
  const name = String(body.name || '').trim();
  if (!name || name.length > 30 || /[-\n\r]/.test(name)) return safeJson(res, 400, { error: '姓名需为 1-30 个字，且不能包含短横线或换行' });
  if (memberByName.has(name)) return safeJson(res, 409, { error: '已存在同名成员，请直接在成员列表编辑' });
  const qq = String(body.qq || '').trim();
  if (!/^\d{5,12}$/.test(qq)) return safeJson(res, 400, { error: '绑定 QQ 号应为 5-12 位数字' });
  if (db.bindings[qq] && db.bindings[qq] !== name) return safeJson(res, 409, { error: '该 QQ 已绑定其他成员' });
  const id = String(body.id || '').trim();
  if (!/^\d{10,12}$/.test(id)) return safeJson(res, 400, { error: '成员编号应为 10-12 位数字，由管理员统一分配' });
  if (memberIdInUse(id, '')) return safeJson(res, 409, { error: '成员编号已被其他成员使用' });
  const email = String(body.email || '').trim().toLowerCase() || `${qq}@qq.com`;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return safeJson(res, 400, { error: '邮箱格式不正确' });
  if (members.some((m) => String(m.email || '').toLowerCase() === email && m.email)) return safeJson(res, 409, { error: '该绑定邮箱已被其他成员使用' });
  const role = String(body.role || '成员').trim().slice(0, 40) || '成员';
  const groups = (Array.isArray(body.groups) ? body.groups : String(body.groups || '').split(/[,，、\s]+/))
    .map((g) => String(g).trim()).filter(Boolean).slice(0, 20);
  const joinDate = String(body.joinDate || '').trim().slice(0, 20) || new Date().toISOString().slice(0, 10);
  let avatar = '';
  try { avatar = normalizeMemberAvatar(req, body.avatar || ''); }
  catch (err) { return safeJson(res, 400, { error: err.message }); }
  const member = {
    name,
    role,
    groups,
    qq,
    minid: String(body.minid || '').trim().slice(0, 80),
    id,
    joinDate,
    avatar,
    bio: String(body.bio || '').trim().slice(0, 500),
    number: members.reduce((max, m) => Math.max(max, Number(m.number) || 0), 0) + 1,
    email,
  };
  members.push(member);
  memberByName.set(name, member);
  db.bindings[qq] = name;
  db.emailBindings[email] = name;
  db.memberOverrides[name] = {
    role: member.role, groups: member.groups, qq: member.qq, email: member.email, id: member.id,
    minid: member.minid, joinDate: member.joinDate, avatar: member.avatar, bio: member.bio,
  };
  syncMemberIssue(member);
  // 已注册的 QQ 邮箱/绑定邮箱账号立即升级为成员
  for (const user of Object.values(db.users)) {
    const em = String(user.email || '').toLowerCase();
    if (em === email || (user.qq && String(user.qq) === qq)) {
      user.memberName = name;
      user.role = 'member';
    }
  }
  saveDb();
  persistMembers();
  res.status(201).json({ ok: true, member: publicAdminMember(member), message: '成员已添加，成员 QQ 登录后即可绑定并编辑个人档案' });
});

/* ---------------- 内容管理 ---------------- */

app.get('/api/review/content', requireAdmin, (req, res) => {
  const type = canonicalType(String(req.query.type || 'maps'));
  if (type !== 'maps' && type !== 'blogs') return safeJson(res, 400, { error: '类型不正确' });
  const q = String(req.query.q || '').trim().toLowerCase();
  const list = content[type]
    .filter((item) => !q || String(item.title || '').toLowerCase().includes(q) || String(item.number).includes(q))
    .map((item) => ({
      number: item.number,
      title: item.title,
      author: item.user?.login || '未知',
      date: item.created_at || '',
      hidden: isHidden(type, item.number),
      body: item.body || '',
    }));
  res.json({ type, items: list });
});

app.post('/api/review/content/hide', requireAdmin, (req, res) => {
  const type = canonicalType(String(req.body?.type || ''));
  if (type !== 'maps' && type !== 'blogs') return safeJson(res, 400, { error: '类型不正确' });
  const number = Number.parseInt(req.body?.number, 10);
  const hidden = req.body?.hidden !== false;
  db.hidden = db.hidden.filter((h) => !(h.type === type && Number(h.number) === number));
  if (hidden) db.hidden.push({ type, number, hiddenAt: nowMs(), by: req.admin.name });
  saveDb();
  res.json({ ok: true, hidden });
});

app.post('/api/review/content/:type/:number', requireAdmin, (req, res) => {
  const type = canonicalType(String(req.params.type));
  if (type !== 'maps' && type !== 'blogs') return safeJson(res, 400, { error: '类型不正确' });
  const number = Number.parseInt(req.params.number, 10);
  const issue = content[type].find((item) => Number(item.number) === number);
  if (!issue) return safeJson(res, 404, { error: '内容不存在' });
  if (req.body?.title !== undefined) issue.title = String(req.body.title).trim().slice(0, 120);
  if (req.body?.body !== undefined) issue.body = String(req.body.body).slice(0, 20000);
  if (req.body?.hidden !== undefined) {
    db.hidden = db.hidden.filter((h) => !(h.type === type && Number(h.number) === number));
    if (req.body.hidden) db.hidden.push({ type, number, hiddenAt: nowMs(), by: req.admin.name });
  }
  saveDb();
  persistMembers();
  res.json({ ok: true, item: { number: issue.number, title: issue.title, hidden: isHidden(type, number) } });
});

/* ---------------- 白名单 ---------------- */

app.get('/api/review/whitelist', requireAdmin, (req, res) => {
  res.json({ whitelist: Object.values(db.whitelist).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)) });
});

app.post('/api/review/whitelist', requireAdmin, (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const name = String(req.body?.name || '').trim().slice(0, 40);
  const role = String(req.body?.role || '管理员').trim().slice(0, 40);
  const memberName = String(req.body?.memberName || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) return safeJson(res, 400, { error: '请填写正确的邮箱地址' });
  if (memberName && !memberByName.has(memberName)) return safeJson(res, 404, { error: '成员不存在' });
  const prev = db.whitelist[email] || {};
  const notify = req.body?.notify !== undefined ? Boolean(req.body.notify) : (prev.notify !== undefined ? prev.notify !== false : true);
  db.whitelist[email] = {
    ...prev, email, name: name || prev.name || memberName || '管理员', role, memberName,
    active: true, notify, createdAt: prev.createdAt || nowMs(),
  };
  saveDb();
  res.json({ ok: true, whitelist: Object.values(db.whitelist) });
});

app.post('/api/review/whitelist/:email/notify', requireAdmin, (req, res) => {
  const email = String(req.params.email || '').toLowerCase();
  const entry = db.whitelist[email];
  if (!entry) return safeJson(res, 404, { error: '白名单成员不存在' });
  entry.notify = Boolean(req.body?.notify);
  saveDb();
  res.json({ ok: true, email, notify: entry.notify });
});

app.post('/api/review/mail/test', requireAdmin, (req, res) => {
  const to = String(req.admin.email || '').toLowerCase();
  if (!to) return safeJson(res, 400, { error: '当前管理员没有邮箱' });
  const url = String(config.REVIEW_URL || 'https://jgcgzs.github.io/acns/review/');
  const text = `这是一封来自极光创工作室官网审核系统的测试邮件。\n\n当前管理员：${req.admin.name || to}\n审核后台：${url}\n\n收到此邮件说明白名单审核通知可以正常发送。`;
  const html = mailLayout('审核通知测试', `<p>这是一封来自极光创工作室官网审核系统的测试邮件。</p><p>当前管理员：${mailEsc(req.admin.name || to)}</p><p>收到此邮件说明白名单审核通知可以正常发送。</p>`, url, '打开审核后台');
  const job = enqueueMail({ to, subject: '【极光创工作室】审核通知测试', text, html, type: 'mail-test' });
  res.json({ ok: true, jobId: job ? job.id : null, message: '测试邮件已加入发送队列，请稍后查收' });
});

app.get('/api/review/mail', requireAdmin, (req, res) => {
  const queue = db.mailQueue.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 40).map((j) => ({
    id: j.id, to: j.to, subject: j.subject, type: j.type, postId: j.postId || null,
    status: j.status, attempts: j.attempts || 0, lastError: j.lastError || '',
    createdAt: j.createdAt, sentAt: j.sentAt || null,
  }));
  res.json({
    mail: queue,
    counts: {
      pending: db.mailQueue.filter((j) => j.status === 'pending').length,
      sent: db.mailQueue.filter((j) => j.status === 'sent').length,
      failed: db.mailQueue.filter((j) => j.status === 'failed').length,
    },
    mode: config.MAIL_MODE === 'disabled' ? 'unconfigured' : config.MAIL_MODE,
  });
});

app.delete('/api/review/whitelist/:email', requireAdmin, (req, res) => {
  const email = String(req.params.email || '').toLowerCase();
  if (email === req.admin.email) return safeJson(res, 400, { error: '不能移除当前登录账号' });
  delete db.whitelist[email];
  for (const [hash, session] of Object.entries(db.sessions)) {
    if (session.kind === 'review' && session.email === email) delete db.sessions[hash];
  }
  saveDb();
  res.json({ ok: true });
});

/* ---------------- 快速搜索 ---------------- */

app.get('/api/review/search', requireAdmin, (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  if (!q) return res.json({ members: [], users: [], posts: [], content: [] });
  const membersHit = members.filter((m) => String(m.name).toLowerCase().includes(q) || String(m.id).includes(q) || String(m.qq).includes(q)).slice(0, 20).map(publicAdminMember);
  const usersHit = Object.values(db.users).filter((u) => String(u.qq).includes(q) || String(u.email).toLowerCase().includes(q) || String(u.name).toLowerCase().includes(q)).slice(0, 20).map(publicUser);
  const postsHit = db.posts.filter((p) => String(p.title).toLowerCase().includes(q) || String(p.id) === q || String(p.author).toLowerCase().includes(q)).slice(0, 20).map((p) => publicPost(p, false, req));
  const contentHit = [];
  for (const type of ['maps', 'blogs']) {
    for (const item of content[type]) {
      if (String(item.number) === q || String(item.title || '').toLowerCase().includes(q)) {
        contentHit.push({ type, number: item.number, title: item.title, hidden: isHidden(type, item.number) });
      }
    }
  }
  res.json({ members: membersHit, users: usersHit, posts: postsHit, content: contentHit.slice(0, 30) });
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
  msg.reviewedBy = req.admin.name || '';
  saveDb();
  notifyMessageStatusChange(msg, action, req.admin);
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
    users: {
      total: Object.keys(db.users).length,
      blocked: Object.values(db.users).filter((u) => u.status === 'blocked').length,
      members: Object.values(db.users).filter((u) => u.role === 'member').length,
      ordinary: Object.values(db.users).filter((u) => u.role !== 'member').length,
    },
    whitelist: Object.keys(db.whitelist).length,
    hidden: db.hidden.length,
    tributes: db.tributes,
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
    console.log(`[acns] 官网已启动: http://127.0.0.1:${config.PORT}/`);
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
