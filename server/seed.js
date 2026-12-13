'use strict';

/**
 * 从 GitHub Issues 迁移地图库、成员库、动态库到服务器本地数据文件。
 * 用法：npm run seed
 * 输出：
 *   data/content.json  （原始 Issues，地图/成员/博客三库）
 *   data/members.json  （成员登录绑定用的整理数据）
 */

const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');

const REPO = 'jgcgzs/acns';
const DATA = path.join(config.ROOT, 'data');

function field(body, name) {
  const re = new RegExp('^' + name + '[：:][ \\t]*(.+)$', 'm');
  const m = body.match(re);
  return m ? m[1].trim() : '';
}

async function fetchIssues(label) {
  const url = `https://api.github.com/repos/${REPO}/issues?labels=${label}&state=open&sort=created&direction=desc&per_page=100`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'acns-memorial-migrate',
      Accept: 'application/vnd.github+json',
      ...(process.env.GITHUB_TOKEN ? { Authorization: 'Bearer ' + process.env.GITHUB_TOKEN } : {}),
    },
  });
  if (!res.ok) throw new Error(`GitHub API ${label} HTTP ${res.status}`);
  const issues = await res.json();
  if (!Array.isArray(issues)) throw new Error('GitHub API 返回结构异常');
  return issues;
}

async function main() {
  const [membersRaw, maps, blogs] = await Promise.all([
    fetchIssues('member'),
    fetchIssues('map'),
    fetchIssues('blog'),
  ]);

  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(
    path.join(DATA, 'content.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), repo: REPO, members: membersRaw, maps, blogs }, null, 2) + '\n',
    'utf8'
  );

  const members = membersRaw.map((issue) => {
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
      email: field(body, '绑定邮箱') || (qq ? `${qq}@qq.com` : ''),
      minid: field(body, '迷你号'),
      id: field(body, '编号'),
      joinDate: field(body, '入室时间'),
      avatar,
      bio: field(body, '简介'),
      number: issue.number,
    };
  }).filter((m) => m.name);

  fs.writeFileSync(
    path.join(DATA, 'members.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), source: 'github issues', members }, null, 2) + '\n',
    'utf8'
  );

  console.log(`已迁移：成员 ${membersRaw.length}、地图 ${maps.length}、动态 ${blogs.length}。`);
  console.log(`成员档案 ${members.length} 位，其中 ${members.filter((m) => m.qq).length} 位含 QQ。`);
}

main().catch((err) => {
  console.error('数据迁移失败：', err.message);
  process.exit(1);
});
