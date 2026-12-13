'use strict';

/**
 * 从 GitHub Issues 重新生成成员档案快照 data/members.json
 * 用法：npm run seed
 */

const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');

const REPO = 'jgcgzs/acns';
const OUT = path.join(config.ROOT, 'data', 'members.json');

function field(body, name) {
  const re = new RegExp('^' + name + '[：:][ \\t]*(.+)$', 'm');
  const m = body.match(re);
  return m ? m[1].trim() : '';
}

async function main() {
  const url = `https://api.github.com/repos/${REPO}/issues?labels=member&state=open&per_page=100`;
  const res = await fetch(url, { headers: { 'User-Agent': 'acns-memorial', Accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error('GitHub API HTTP ' + res.status);
  const issues = await res.json();
  const members = issues.map((issue) => {
    const title = String(issue.title || '').trim();
    const parts = title.split('-');
    const name = parts[0].trim();
    const role = parts.slice(1).join('-').trim();
    const body = issue.body || '';
    const avatar = field(body, '头像');
    let qq = '';
    if (/^\d{5,11}$/.test(avatar)) qq = avatar;
    else {
      const m = avatar.match(/[?&](?:dst_uin|nk)=(\d+)/);
      if (m) qq = m[1];
    }
    return {
      name,
      role,
      groups: field(body, '组别').split(/[,，、\s]+/).filter(Boolean),
      qq,
      minid: field(body, '迷你号'),
      id: field(body, '编号'),
      joinDate: field(body, '入室时间'),
      avatar,
      bio: field(body, '简介'),
      number: issue.number,
    };
  }).filter((m) => m.name);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), source: 'github issues', members }, null, 2) + '\n', 'utf8');
  console.log(`已写入 ${OUT}，共 ${members.length} 位成员，${members.filter((m) => m.qq).length} 位含 QQ。`);
}

main().catch((err) => {
  console.error('生成成员档案失败：', err.message);
  process.exit(1);
});
