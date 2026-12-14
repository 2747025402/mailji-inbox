# 邮集 · 收件台 — Cloudflare Pages 部署

**线上地址：https://mailji.pages.dev**

静态页 + Pages Functions 代理，无需服务器。前端与本地版一致（[public/index.html](public/index.html)），
取件逻辑由 Pages Functions 承担，另提供一套带 API Key 的 REST 接口。

| 路由 | 作用 |
|---|---|
| `POST /api/resolve` | 用「邮箱 + 取件链接」换 `content_url` 凭证，自动补 `Origin/Referer` |
| `GET /api/fetch?url=` | 白名单域代理，回传状态码、`X-OTP-Cursor` 等头、JSON 与原始文本 |
| `GET /api/otp?content_url=&ids=` | 按 id 顺序（最新优先）逐封取正文抽验证码 |
| `POST /api/v1/keys` | 注册 API Key（需 `MAILJI_ADMIN_TOKEN`） |
| `GET /api/v1/mailboxes` | 邮箱清单 / 新增 / 删除 |
| `GET /api/v1/mailboxes/:id/messages` | 邮件列表 |
| `GET /api/v1/mailboxes/:id/messages/:mid` | 单封正文（含验证码） |
| `GET /api/v1/mailboxes/:id/otp` | 取最新验证码，支持 `?wait=15` 长轮询 |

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
| KV 绑定 | `MAILJI_KV` → `0325ebfdd52044a69832c33dc21c6475` |

---

## 一、API 使用

### 1. 拿 API Key

Key 只能由持有 `MAILJI_ADMIN_TOKEN` 的人签发（在 Cloudflare Pages 项目里配环境变量）。

```bash
curl -X POST https://mailji.pages.dev/api/v1/keys \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"label":"我的应用"}'
```

返回：

```json
{ "ok": true, "api_key": "mj_xxxxxxxx…", "quota": { "mailboxes": 200, "otp_per_day": 5000 } }
```

之后所有请求带 `Authorization: Bearer mj_xxx` 或 `X-API-Key: mj_xxx`。

### 2. 添加邮箱

```bash
curl -X POST https://mailji.pages.dev/api/v1/mailboxes \
  -H "Authorization: Bearer mj_xxx" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "drives00_revue@icloud.com",
    "api_url": "https://mail.lzyozs.online/api/v1/otp?token=icm_xxx",
    "group": "默认"
  }'
```

会先验证取件链接，通过才入库；失败返回 `400 RESOLVE_FAILED`。

### 3. 取最新验证码

```bash
# 立刻返回
curl "https://mailji.pages.dev/api/v1/mailboxes/<id>/otp" \
  -H "Authorization: Bearer mj_xxx"

# 长轮询：最多等 15 秒，有新邮件立刻返回
curl "https://mailji.pages.dev/api/v1/mailboxes/<id>/otp?wait=15" \
  -H "Authorization: Bearer mj_xxx"
```

响应：

```json
{
  "ok": true,
  "found": true,
  "otp": "8137144",
  "message_id": 1309320,
  "subject": "github",
  "received_at": "2026-12-14T04:58:58Z",
  "from": [{ "name": "深情", "email": "..." }],
  "waited_ms": 898
}
```

没取到：`{ "ok": true, "found": false, "waited_ms": 15000 }`

### 4. 邮件列表 / 正文

```bash
curl "https://mailji.pages.dev/api/v1/mailboxes/<id>/messages?limit=20&offset=0" \
  -H "Authorization: Bearer mj_xxx"

curl "https://mailji.pages.dev/api/v1/mailboxes/<id>/messages/1309320" \
  -H "Authorization: Bearer mj_xxx"
```

正文接口额外返回 `text`、`html`、`attachments`、`otp`（自动抽取）。

### 5. 其他

```bash
curl https://mailji.pages.dev/api/v1/keys -H "Authorization: Bearer mj_xxx"      # 账户与用量
curl -X DELETE https://mailji.pages.dev/api/v1/mailboxes/<id> -H "..."          # 删邮箱
curl -X DELETE https://mailji.pages.dev/api/v1/keys -H "..."                    # 吊销 Key
```

### 错误码

| code | HTTP | 含义 |
|---|---|---|
| `UNAUTHORIZED` | 401 | 缺 Key / Key 无效 |
| `INVALID_EMAIL` / `INVALID_URL` | 400 | 参数格式错 |
| `RESOLVE_FAILED` | 400 | 取件链接验证不通过 |
| `ALREADY_EXISTS` | 409 | 邮箱重复 |
| `NOT_FOUND` | 404 | 邮箱/邮件不存在 |
| `QUOTA_EXCEEDED` | 429 | 超配额 |
| `UPSTREAM_ERROR` | 502 | 上游取件服务异常 |

所有响应都带 CORS 头，浏览器可直接调用；`OPTIONS` 返回 204。

---

## 二、日常更新

```bash
cd cloudflare
git add -A
git commit -m "说明"
git push
```

推上去后 Cloudflare 自动构建部署，约 1 分钟内生效。

### 直接上传（跳过 Git 构建）

```bash
cd cloudflare
npx wrangler pages deploy public --project-name mailji --branch main
```

---

## 三、本地预览

```bash
cd cloudflare
MAILJI_ADMIN_TOKEN=dev-admin-token node preview.mjs 18990
# 打开 http://127.0.0.1:18990/
```

`preview.mjs` 会：

- 静态文件走 `public/`
- `/api/**` 直接调用 `functions/` 里的真实处理函数
- 模拟 Cloudflare KV（内存版，重启清空）
- 支持 `[id]` / `[mid]` 动态路由

> Windows 下 `wrangler pages dev` 会报 `miniflare-email-store` 拒绝访问，
> 用 `preview.mjs` 即可，行为一致。

---

## 四、使用

1. 打开 https://mailji.pages.dev
2. 「＋ 粘贴导入」，一行一条：
   ```
   drives00_revue@icloud.com----https://mail.lzyozs.online/api/v1/otp?token=...
   ```
3. 左侧选中邮箱 → 顶部显示**最新验证码**，右侧看邮件列表与正文

数据存在浏览器 `localStorage`（key `mailji_local_v3`），换设备需重新导入；
「导出」可备份成 JSON。

> 源码里**不含任何真实取件链接**——链接即凭证，由使用者自己导入。

---

## 五、验证记录

线上实测：

```
GET  /                        -> 200
POST /api/resolve             -> ok=true, mailbox id=120546
GET  /api/fetch (列表)         -> ok=true total=12
GET  /api/otp                 -> {"otp":"8137144","message_id":1309320}
GET  /api/fetch (外部域)       -> {"ok":false,"error":"目标不在白名单内"}
```

本地 API 全流程实测：

```
POST /api/v1/keys                          -> api_key mj_xxx
POST /api/v1/mailboxes                     -> id 3a97e5503221430f
GET  /api/v1/mailboxes                     -> count=1
GET  /api/v1/mailboxes/<id>                -> preview.total=12
GET  /api/v1/mailboxes/<id>/messages       -> total=12, 3 条
GET  /api/v1/mailboxes/<id>/messages/:mid  -> text="8137144", otp="8137144"
GET  /api/v1/mailboxes/<id>/otp            -> otp=8137144, waited_ms=898
GET  /api/v1/mailboxes (错误 Key)           -> 401 UNAUTHORIZED
```

验证码抽取回归：

```
"Your account needs a confirmed email address\nVerify: https://x/y?token=abc123def456ghi" -> null
"Here is your code\n98844763\nthanks"                                                     -> 98844763
"您的验证码为: 952645 有效期10分钟"                                                          -> 952645
```

---

## 六、文件说明

```
cloudflare/
├─ public/
│  ├─ index.html              前端（双主题、验证码主视觉、邮件列表 + 内联正文）
│  └─ mark.svg                iCloud 云朵图标
├─ functions/
│  ├─ _lib/
│  │  ├─ cluster.js           上游请求、白名单、验证码抽取
│  │  └─ api.js               API 鉴权、KV 存储、字段整形
│  ├─ api/
│  │  ├─ resolve.js           POST /api/resolve
│  │  ├─ fetch.js             GET  /api/fetch
│  │  ├─ otp.js               GET  /api/otp
│  │  └─ v1/
│  │     ├─ keys.js           /api/v1/keys
│  │     └─ mailboxes/
│  │        ├─ index.js       /api/v1/mailboxes
│  │        ├─ [id].js        /api/v1/mailboxes/:id
│  │        ├─ otp.js         /api/v1/mailboxes/:id/otp
│  │        └─ messages/
│  │           ├─ index.js    /api/v1/mailboxes/:id/messages
│  │           └─ [mid].js    /api/v1/mailboxes/:id/messages/:mid
├─ preview.mjs                零依赖本地预览（含 KV 模拟）
├─ wrangler.toml              Pages 配置 + KV 绑定
└─ package.json               scripts + wrangler devDependency
```

## 七、注意

- `/api/fetch` 只代理白名单域，不会被当成通用代理滥用
- 取件链接本身就是访问凭证；站点是公开的，**不要在页面里写死链接**
- API Key 存在 KV，吊销即失效；`MAILJI_ADMIN_TOKEN` 只在服务端环境变量里
- 如需限制网页访问，可给 `mailji.pages.dev` 加 **Cloudflare Access**
