# line-mcp：把 LINE 官方帳號接給 AI 助理

一支 Cloudflare Worker 做兩件事：

1. 收 LINE 傳來的訊息，驗證後存進信箱（D1 資料庫）。
2. 把信箱開成 MCP 工具，讓 AI 助理（例如 Grok Bot）讀訊息、回覆、推播。

LINE 的金鑰只放在 Worker 裡，AI 助理拿不到；助理只拿得到一組連線用的 MCP 密碼。
全部資源都在你自己的 Cloudflare 帳號，免費方案就夠。

```
LINE  ──webhook──▶  Worker（驗簽、去重、存信箱）──叫醒──▶  AI 助理
LINE  ◀──回覆／推播──  Worker  ◀──MCP 工具──────────────  AI 助理
```

## 最簡單的用法：讓 bot 幫你裝

把「LINE 小幫手」這個 Grok Bot 範本加進你的 Grok Bot，跟它說「幫我接 LINE」。你只要做這些事：

1. 按同意，授權它用你的 Cloudflare。
2. 到 LINE Developers Console 複製 Channel secret 與 Channel access token，打開 Use webhook，並關掉自動回應。
3. 到 Cloudflare 貼上 `LINE_CHANNEL_SECRET`、`LINE_CHANNEL_ACCESS_TOKEN`、`WAKE_AUTH`。
4. 在 LINE 傳一句「測試」。

Webhook URL 由 bot 呼叫 `line_setup_check` 自動設定並驗證，不必自己貼、也不必按 Verify。

bot 的說明與 8 個 skill 在 [`bot-template/`](bot-template/)。

## 自己裝

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/darrell-tw/line-mcp)

部署頁會自動建資料庫，並請你填這幾個值：

| 名稱 | 內容 |
|---|---|
| `LINE_CHANNEL_SECRET` | LINE Developers Console → channel → Basic settings |
| `LINE_CHANNEL_ACCESS_TOKEN` | 同一個 channel → Messaging API 分頁最下面按 Issue |
| `MCP_TOKEN` | AI 助理連線用的密碼，30 字以上的隨機英數字 |
| `WAKE_URL`、`WAKE_AUTH` | 選填：助理的 webhook 網址，以及 Authorization 的值。只貼金鑰也可以，Worker 會自動加上 `Bearer `。若貼成整行 `Authorization: Bearer …`，Worker 會去掉開頭的標頭名稱 |

部署完：

- LINE 的 Webhook URL 填 `https://<你的 Worker 網址>/line/webhook`
- 助理的 MCP 網址填 `https://<你的 Worker 網址>/mcp`，header 帶 `Authorization: Bearer <MCP_TOKEN>`
- 不能設 header 的客戶端改用 `https://<你的 Worker 網址>/mcp/<MCP_TOKEN>`

## 工具

| 工具 | 用途 |
|---|---|
| `line_get_messages` | 讀還沒處理的訊息；`addressed` 表示一對一、被 @、或含關鍵字 |
| `line_reply` | 回一則訊息（免費）；回覆憑證過期會報 `reply_token_expired`，`allow_push: true` 才改用推播 |
| `line_push` | 主動推播（算每月額度）；`idempotency_key` 防重送 |
| `line_mark_handled` | 不用回的訊息標成已處理 |
| `line_list_conversations` | 有哪些群組與個人 |
| `line_get_history` | 某個對話最近的收發紀錄 |
| `line_validate_messages` | 送出前請 LINE 驗證 Flex 卡片 |
| `line_get_quota` | 推播額度、已用、剩餘 |
| `line_setup_check` | 設定完成後自動寫入並驗證 LINE Webhook、檢查 Use webhook、Access Token 與叫醒網址；只回報是否成功，不回傳任何金鑰 |

## 設定值（`wrangler.toml` 的 `[vars]`）

| 名稱 | 預設 | 說明 |
|---|---|---|
| `WAKE_FILTER` | `addressed` | `addressed` 只在被叫到時叫醒助理；`all` 每則都叫醒 |
| `WAKE_MODE` | `notify` | `notify` 只通知有新訊息；`raw` 原樣轉送 LINE 的內容 |
| `RETENTION_DAYS` | `14` | 訊息保留天數，過期每天自動清掉 |
| `WAKE_KEYWORDS` | 無 | 選填，逗號分隔；群組訊息含這些字也算被叫到 |
| `ALLOWED_GROUPS` | 無 | 選填，逗號分隔的群組 ID；設了就只收這些群組 |

## 要知道的限制

- MCP 只能由助理主動呼叫，所以要靠 `WAKE_URL` 在訊息進來時叫醒助理。
- LINE 的回覆憑證只能用一次、很快失效；助理回得慢就只能改用推播，推播有每月額度。
- 信箱裡是別人傳給你的訊息，請自己保管好 MCP 密碼。
- 目前只處理文字訊息；圖片與檔案只記類型。

## 開發與測試

```
npm install
npm test                                  # WAKE_AUTH 正規化與 line_setup_check 的單元測試
npx wrangler dev --port 8787 --local     # 需要 .dev.vars，見 test/e2e.mjs 開頭的測試值
node test/mock.mjs /tmp/mock.log          # 假的 LINE 伺服器
node test/e2e.mjs /tmp/mock.log
```
