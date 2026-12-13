# acns · 极光创工作室官网库

极光创工作室官网的 2026 年国家公祭日版本。网站代码托管在 **GitHub Pages**；地图库、成员库、动态库、登录和审核数据都在**工作室服务器**上。

## 架构

```text
GitHub 仓库 / GitHub Pages
  └─ 静态页面（HTML / CSS / JS）
        │  config.js 中的 API_BASE
        ▼
工作室服务器（Node）
  ├─ /api/issues/members   成员库（原 GitHub Issues 迁移）
  ├─ /api/issues/maps      地图库
  ├─ /api/issues/blogs     动态库
  ├─ /api/auth/*           QQ 邮箱验证码登录
  ├─ /api/posts            成员投稿与审核
  └─ /review/              审核站
```

页面不再直连 GitHub API。数据全部由服务器读取 `data/content.json` 和 `data/db.json`。

## 页面

- `/` 官网首页：公祭日英雄区、历史时间线、在线公祭、成员作品动态
- `/blog/` 极创博客：动态库 + 审核通过的成员投稿
- `/blog/post.html?id=local-<id>` 成员投稿详情
- `/blog/fireworks.html` 国家公祭日烛光页（原烟花页）
- `/map/` 地图库
- `/Management/` 管理层公示
- `/Management/member.html` 成员档案
- `/review/` 管理后台（白名单 QQ 邮箱验证码登录，GitHub Pages 与服务器均可访问）

## 服务器启动

```powershell
cd D:\星创社\acns
npm install
copy .env.example .env
# 编辑 .env：SMTP 账号、SESSION_SECRET、ADMIN_KEY_FILE、ALLOWED_ORIGINS
npm run seed   # 从 GitHub Issues 迁移成员/地图/动态到 data/content.json
npm start
```

默认地址 `http://127.0.0.1:8787/`，管理后台 `https://jgcgzs.github.io/acns/review/`。

管理员密钥已停用，改为**白名单 QQ 邮箱验证码登录**。首次启动会根据成员档案自动把以下人员加入白名单：

- 室长、副室长
- 管理组组长、副组长
- 官网负责人

白名单可在管理后台「白名单」页增删，登录使用对应的 `QQ号@qq.com` 邮箱。

## GitHub Pages 配置

`config.js` 中的 `API_BASE` 只在非本机访问时启用：

```js
// 当前服务器公网地址（Cloudflare 隧道）
var server = 'https://digital-careers-penguin-disposition.trycloudflare.com';
```

- 通过服务器本机/局域网访问时，`API_BASE` 为空，走同源接口。
- 通过 `https://jgcgzs.github.io/acns/` 访问时，数据与登录请求指向服务器。
- 隧道地址变化时只改 `config.js` 一处，然后推送仓库。
- 页面里不显示服务器地址，也不允许访客修改。

## 邮箱登录规则

1. 支持任意邮箱。
2. 管理员可在后台把成员档案与任意邮箱绑定；绑定后，该邮箱登录会自动进入对应成员账号。
3. 未绑定的邮箱会登录为**普通用户**，管理员可在后台转为成员。
4. 被拉黑的用户会立即失去接口访问权限，页面会显示拉黑提示。
5. 邮箱验证码通过 SMTP 发送，10 分钟有效，最多尝试 5 次。

## 管理后台

管理后台支持：

- 普通用户 ↔ 成员互转
- 拉黑 / 解除拉黑用户
- 修改成员编号、绑定 QQ、职位、组别、迷你号、入室时间、头像、简介
- 下架 / 恢复地图、动态、成员投稿
- 按成员编号、成员姓名、QQ、动态编号、地图编号快速搜索
- 按语法格式编辑地图 / 动态正文
- 白名单增删（任意邮箱验证码登录）
- 成员与邮箱绑定，下次登录自动进入成员账号

## 23:59 自动切回原版

`config.js` 按北京时间 2026-12-13 23:59 自动关闭公祭日视觉；登录、投稿、成员绑定和管理后台机制保持不变。GitHub Actions 也配置了 23:59（UTC 15:59）的定时任务作为兜底。

## 数据（全部在服务器，不提交仓库）

- `data/content.json`：地图库、成员库、动态库原始数据，`npm run seed` 生成
- `data/members.json`：成员档案整理数据，`npm run seed` 生成
- `data/db.json`：用户、白名单、投稿、留言、绑定、下架记录、登录态
- `data/uploads/`：投稿封面

## 安全

- 不提交 `.env`、SMTP 密码、数据文件
- 管理后台只允许白名单邮箱验证码登录
- 登录态使用随机 token，服务端只保存 SHA-256 哈希
- 投稿与留言内容在审核后才公开展示
