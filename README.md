# 极光创工作室 · 国家公祭日版（ACNS）

极光创工作室官网的 2026 年国家公祭日版本。全站以黑白素色呈现，新增 QQ 邮箱登录、成员档案绑定、作品动态投稿与审核站。

## 页面

- `/` 官网首页：公祭日英雄区、历史时间线、在线公祭、成员作品动态
- `/blog/` 极创博客：原有博客 + 审核通过的成员投稿
- `/blog/post.html?id=local-<id>` 成员投稿详情
- `/blog/fireworks.html` 国家公祭日烛光页（原烟花页）
- `/map/` 地图库
- `/Management/` 管理层公示
- `/Management/member.html` 成员档案
- `/review/` 审核站（管理员密钥登录）

## 本地启动

```powershell
npm install
copy .env.example .env
# 编辑 .env：SMTP 账号、SESSION_SECRET、ADMIN_KEY_FILE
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

## QQ 邮箱登录规则

1. 只支持 `数字@qq.com`。
2. 取邮箱前的 QQ 号。
3. 优先匹配管理员手动绑定；否则匹配成员档案中头像字段登记的 QQ 号。
4. 匹配成功后签发登录态，并锁定该成员的档案、任务与投稿。
5. 邮箱验证码通过 SMTP 发送，10 分钟有效，最多尝试 5 次。

## 投稿审核

成员登录后可发布「动态」或「作品」，投稿状态为 `pending`。管理员在审核站通过后，投稿才会出现在博客列表和首页「成员作品动态」中。

## 数据

- `data/members.json`：成员档案快照（来自 GitHub Issues，运行 `npm run seed` 更新）
- `data/db.json`：运行数据（投稿、留言、绑定、登录态），**不要提交**
- `data/admin.json`：管理员密钥哈希，**不要提交**
- `data/uploads/`：投稿封面，**不要提交**

## 部署说明

本版本需要 Node 服务端支持登录与审核，不能只依赖 GitHub Pages 静态托管。静态页面必须由本服务端的同源地址访问，页面里不写服务器地址；换服务器只改 `.env` 和 `config.js`（通常保持空字符串）。

## 安全

- 不提交 `.env`、SMTP 密码、管理员密钥、`db.json`
- 管理员密钥使用 scrypt 哈希存储
- 登录态使用随机 token，服务端只保存 SHA-256 哈希
- 投稿与留言内容在审核后才公开展示
