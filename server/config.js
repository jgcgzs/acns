'use strict';

/**
 * 极光创工作室 · 国家公祭日版
 * 服务端配置：只从环境变量与根目录 .env 读取，不在页面暴露服务器地址。
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');

function parseEnvFile(file) {
  if (!fs.existsSync(file)) return {};
  const out = {};
  const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

const fileEnv = parseEnvFile(path.join(ROOT, '.env'));
const env = { ...fileEnv, ...process.env };

function int(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

function bool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return /^(1|true|yes|on)$/i.test(String(value));
}

const PORT = int(env.PORT, 8787);
const HOST = env.HOST || '0.0.0.0';
const DATA_DIR = path.resolve(ROOT, env.DATA_DIR || 'data');
const PUBLIC_ORIGIN = (env.PUBLIC_ORIGIN || `http://127.0.0.1:${PORT}`).replace(/\/+$/, '');
const IS_TEST = bool(env.ACNS_TEST, false);

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });

function loadSecret() {
  if (env.SESSION_SECRET && env.SESSION_SECRET.length >= 24) return env.SESSION_SECRET;
  const file = path.join(DATA_DIR, '.session-secret');
  if (fs.existsSync(file)) {
    const value = fs.readFileSync(file, 'utf8').trim();
    if (value.length >= 24) return value;
  }
  const value = crypto.randomBytes(36).toString('base64url');
  fs.writeFileSync(file, value + '\n', { mode: 0o600 });
  return value;
}

function defaultDesktopDir() {
  if (process.platform !== 'win32') return path.join(os.homedir(), 'Desktop');
  const candidates = [
    path.join(os.homedir(), 'Desktop'),
    process.env.USERPROFILE ? path.join(process.env.USERPROFILE, 'Desktop') : null,
    'D:\\Users\\stell\\Desktop',
  ].filter(Boolean);
  for (const dir of candidates) {
    try {
      if (fs.statSync(dir).isDirectory()) return dir;
    } catch {
      /* ignore */
    }
  }
  return candidates[0];
}

const ADMIN_KEY_FILE = env.ADMIN_KEY_FILE
  ? path.resolve(env.ADMIN_KEY_FILE)
  : path.join(defaultDesktopDir(), '极光创工作室-审核密钥.txt');

const SMTP = {
  host: env.SMTP_HOST || '',
  port: int(env.SMTP_PORT, 465),
  secure: bool(env.SMTP_SECURE, true),
  user: env.SMTP_USER || '',
  pass: env.SMTP_PASS || '',
  from: env.SMTP_FROM || (env.SMTP_USER ? `极光创工作室 <${env.SMTP_USER}>` : '极光创工作室 <no-reply@localhost>'),
};

const MAIL_MODE = (() => {
  if (env.ACNS_MAIL_MODE) return env.ACNS_MAIL_MODE;
  return SMTP.host && SMTP.user && SMTP.pass ? 'smtp' : 'disabled';
})();

module.exports = {
  ROOT,
  PORT,
  HOST,
  DATA_DIR,
  PUBLIC_ORIGIN,
  IS_TEST,
  SESSION_SECRET: loadSecret(),
  ADMIN_KEY_FILE,
  SMTP,
  MAIL_MODE,
  TRUST_PROXY: int(env.TRUST_PROXY, 1),
  SESSION_DAYS: int(env.SESSION_DAYS, 7),
  ADMIN_SESSION_HOURS: int(env.ADMIN_SESSION_HOURS, 12),
  CODE_TTL_SECONDS: int(env.CODE_TTL_SECONDS, 600),
  SITE_NAME: '极光创工作室',
  MEMORIAL_YEAR: 2026,
  REVIEW_URL: env.REVIEW_URL || 'https://jgcgzs.github.io/acns/review/',
  ALLOWED_ORIGINS: (env.ALLOWED_ORIGINS || 'https://jgcgzs.github.io,http://127.0.0.1:8787,http://localhost:8787,http://192.168.0.108:8787')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
};
