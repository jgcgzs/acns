'use strict';

/**
 * 管理员密钥工具：
 *   node server/admin-key.js           查看密钥文件位置
 *   node server/admin-key.js --rotate  重新生成管理员密钥并覆盖桌面文件
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('./config');

const ADMIN_FILE = path.join(config.DATA_DIR, 'admin.json');

function scryptHash(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function newKey() {
  const raw = crypto.randomBytes(12).toString('base64url').toUpperCase().replace(/[-_]/g, '').slice(0, 16);
  return 'ACNS-' + raw.match(/.{1,4}/g).join('-');
}

function writeKeyFile(key) {
  fs.mkdirSync(path.dirname(config.ADMIN_KEY_FILE), { recursive: true });
  const content = [
    '极光创工作室 · 国家公祭日版',
    '管理员审核密钥（请勿外传）',
    '========================================',
    `审核网站：${config.PUBLIC_ORIGIN}/review/`,
    `管理员密钥：${key}`,
    `生成时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}`,
    '========================================',
    '说明：',
    '1. 该密钥仅用于审核站登录，可审核成员投稿、公祭留言、绑定成员 QQ。',
    '2. 请勿把本文件发给他人；如泄露请再次运行 --rotate。',
    '3. 本文件由服务器自动生成。',
    '',
  ].join('\r\n');
  fs.writeFileSync(config.ADMIN_KEY_FILE, content, 'utf8');
}

if (process.argv.includes('--rotate') || !fs.existsSync(ADMIN_FILE)) {
  const key = newKey();
  const salt = crypto.randomBytes(16).toString('hex');
  fs.writeFileSync(ADMIN_FILE, JSON.stringify({ salt, hash: scryptHash(key, salt), createdAt: new Date().toISOString() }, null, 2), 'utf8');
  writeKeyFile(key);
  console.log('已生成新的管理员密钥并写入：');
  console.log(config.ADMIN_KEY_FILE);
} else {
  console.log('管理员密钥文件：');
  console.log(config.ADMIN_KEY_FILE);
  console.log('如需重置密钥，运行：node server/admin-key.js --rotate');
}
