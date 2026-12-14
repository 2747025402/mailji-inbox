# icloud · 收件台 — Cloudflare Pages 部署

**线上地址：https://mailji.pages.dev**

静态页 + Pages Functions 代理，无需服务器。前端与本地版一致（[public/index.html](public/index.html)），
取件逻辑由三个 Functions 承担：

| 路由 | 作用 |
|---|---|
| `POST /api/resolve` | 用「邮箱 + 取件链接」换 `content_url` 凭证，自动补 `Origin/Referer` |
| `GET /api/fetch?url=` | 白名单域代理，回传状态码、`X-OTP-Cursor` 等头、JSON 与原始文本 |
| `GET /api/otp?content_url=&ids=` | 按 id 顺序（最新优先）逐封取正文抽验证码 |

白名单：`cluster.lzyozs.online`、`mail.lzyozs.online`（避免部署成公开开放代理）。

---

## 部署状态

| 项 | 值 |
|---|---|
| Pages 项目 | `mailji` |
| 生产域名 | https://mailji.pages.dev |
| 仓库 | https://github.com/2747025402/mailji-inbox |
| 分支 | `main` |
| 构建输出目录 | `public` |
| 触发方式 | `git push` 自动构建（Git 集成已绑定） |

---

## 一、日常更新

```bash
cd cloudflare
git add -A
git commit -m "说明"
git push
```

推上去后 Cloudflare 自动构建部署，约 1 分钟内生效。

### 手动触发一次构建

```bash
curl -X POST "https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/pages/projects/mailji/deployments" \
  -H "Authorization: Bearer <CF_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"branch":"main"}'
```

### 直接上传（跳过 Git 构建）

```bash
cd cloudflare
npx wrangler pages deploy public --project-name mailji --branch main
```

---

## 二、本地预览

### 零依赖预览（推荐，不需要 wrangler）

```bash
cd cloudflare
node preview.mjs 18990
# 打开 http://127.0.0.1:18990/
```

`preview.mjs` 直接调用 `functions/api/*.js` 的真实处理函数，行为与线上一致。

### wrangler 预览

```bash
cd cloudflare
npm install
npx wrangler pages dev public --port 18990
```

> Windows 下若报 `CreateDirectory: #5 拒绝访问, path = miniflare-email-store`，
> 是 workerd 的临时目录权限问题，改用 `preview.mjs` 即可。

---

## 三、使用

1. 打开 https://mailji.pages.dev
2. 「＋ 粘贴导入」，一行一条：
   ```
   drives00_revue@icloud.com----https://mail.lzyozs.online/api/v1/otp?token=...
   ```
3. 左侧选中邮箱 → 顶部显示**最新验证码**（从最新邮件正文抽取），右侧看邮件列表与正文

数据存在浏览器 `localStorage`（key `mailji_local_v3`），换设备需重新导入；
「导出」可备份成 JSON。

> 源码里**不含任何真实取件链接**——链接即凭证，由使用者自己导入。

---

## 四、验证记录

线上 `https://mailji.pages.dev` 实测（走真实 cluster 接口）：

```
GET  /                        -> 200
POST /api/resolve             -> ok=true, mailbox id=120546
GET  /api/fetch (列表)         -> ok=true total=12 items=5
GET  /api/otp                 -> {"otp":"8137144","message_id":1309320}
GET  /api/fetch (正文)         -> ok=true status=200 subject=github
GET  /api/fetch (外部域)       -> {"ok":false,"error":"目标不在白名单内"}
```

验证码抽取回归：

```
"Your account needs a confirmed email address\nVerify: https://x/y?token=abc123def456ghi" -> null
"Here is your code\n98844763\nthanks"                                                     -> 98844763
"您的验证码为: 952645 有效期10分钟"                                                          -> 952645
GitHub launch code 完整正文                                                                 -> 98844763
```

---

## 五、文件说明

```
cloudflare/
├─ public/index.html          前端（双主题、验证码主视觉、邮件列表 + 正文）
├─ functions/
│  ├─ _lib/cluster.js         上游请求、白名单、验证码抽取
│  ├─ api/resolve.js          POST /api/resolve
│  ├─ api/fetch.js            GET  /api/fetch
│  └─ api/otp.js              GET  /api/otp
├─ preview.mjs                零依赖本地预览
├─ wrangler.toml              Pages 配置
└─ package.json               scripts + wrangler devDependency
```

## 六、注意

- `/api/fetch` 只代理白名单域，不会被当成通用代理滥用
- 取件链接本身就是访问凭证；站点是公开的，**不要在页面里写死链接**
- 如需限制访问，可在 Cloudflare 给 `mailji.pages.dev` 加 **Cloudflare Access**
- `localStorage` 里的邮箱清单只存在访问者自己的浏览器

