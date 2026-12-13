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
- `/review/` 审核站（管理员密钥登录，GitHub Pages 与服务器均可访问）

## 服务器启动

```powershell
cd D:\星创社\acns
npm install
copy .env.example .env
# 编辑 .env：SMTP 账号、SESSION_SECRET、ADMIN_KEY_FILE、ALLOWED_ORIGINS
npm run seed   # 从 GitHub Issues 迁移成员/地图/动态到 data/content.json
npm start
```

默认地址 `http://127.0.0.1:8787/`，审核站 `http://127.0.0.1:8787/review/`。

首次启动会在桌面生成：

```text
极光创工作室-审核密钥.txt
```

该文件包含审核站地址与管理员密钥，请勿外传。密钥泄露后执行：

```powershell
node server/admin-key.js --rotate
```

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

## QQ 邮箱登录规则

1. 只支持 `数字@qq.com`。
2. 取邮箱前的 QQ 号。
3. 优先匹配管理员手动绑定；否则匹配成员档案中头像字段登记的 QQ 号。
4. 匹配成功后签发登录态，并锁定该成员的档案、任务与投稿。
5. 邮箱验证码通过 SMTP 发送，10 分钟有效，最多尝试 5 次。

## 投稿审核

成员登录后可发布「动态」或「作品」，投稿状态为 `pending`。管理员在审核站通过后，投稿才会出现在博客列表和首页「成员作品动态」中。

## 数据（全部在服务器，不提交仓库）

- `data/content.json`：地图库、成员库、动态库原始数据，`npm run seed` 生成
- `data/members.json`：成员档案整理数据，`npm run seed` 生成
- `data/db.json`：投稿、留言、绑定、登录态
- `data/admin.json`：管理员密钥哈希
- `data/uploads/`：投稿封面

## 安全

- 不提交 `.env`、SMTP 密码、管理员密钥、数据文件
- 管理员密钥使用 scrypt 哈希存储
- 登录态使用随机 token，服务端只保存 SHA-256 哈希
- 投稿与留言内容在审核后才公开展示
