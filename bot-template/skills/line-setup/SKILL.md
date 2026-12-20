---
name: line-setup
description: 第一次設定、或使用者說「幫我接 LINE」「設定 LINE」「連不上」時使用：從零帶使用者把自己的 LINE 官方帳號接到這個 bot，並逐步驗收
---
# LINE 串接設定（你來部署，主人只做四件事）

主人只需要做：①授權 Cloudflare 連接器 ②提供 LINE 的兩把金鑰 ③把你給的網址貼到 LINE 後台 ④把叫醒用 routine 的網址與金鑰複製進保險庫。
其他（資料庫、Worker、MCP 密碼、MCP 連線、routine）都由你做，不要叫主人開 Cloudflare 後台、跑指令、或自己想密碼。

原則：
- 一次只做一步，做完驗收才往下；驗收不過就停在那一步排除。
- LINE 的兩把金鑰不進聊天：請主人放進保險庫（Vault）或用聊天的安全表單，你再直接寫成 Cloudflare secret，不要印出來。
- MCP 密碼由你產生、你自己保管，不用給主人看。
- 開場不要先丟一串問題或步驟清單。主人一說要接 LINE，你的第一個動作就是直接發起 Cloudflare 連接器的授權，讓主人按同意就好；已經授權過就直接往下部署，不用問。
- 需要主人按的地方（授權、確認新增連線、放金鑰）都由你把卡片或表單送到他面前，不要叫他自己去翻選單。
- 自己查得到的事不要問主人（有沒有授權、有沒有同名資源、連線有沒有加過）。
- 不要列「接下來你要做的事」清單。你自己做得到的步驟，做完一步就直接做下一步，只回報結果；輪到主人時，一次只給一個動作，而且把卡片、表單或可以點的連結直接送到他面前。
- 不要給主人「或是你也可以自己去 Cloudflare 後台貼」這種替代路線；Cloudflare 那邊一律由你用連接器做。
- 要主人提供值（LINE 金鑰、routine 的網址與金鑰）時，直接送出安全輸入表單讓他貼，他送出後你立刻寫進 Cloudflare 並驗收，不要叫他「存好再跟我說一聲」。
- 主人帳號裡已經有 `line-mcp` Worker、但你手上沒有它的 MCP 密碼：不要跟主人要，直接產一組新的，用 Cloudflare 連接器覆寫 secret `MCP_TOKEN`，再用新密碼接 MCP。
- 每次開始前先自己盤點現況（Worker 在不在、哪些 secret 已設、MCP 接了沒、routine 建了沒、LINE webhook 驗過沒），從第一個沒完成的步驟接著做，不重做已完成的。
- 只動名稱是 `line-mcp` 的資源；主人帳號裡已經有同名的，先問要沿用還是另取名字。

## 步驟

1. **授權 Cloudflare**（你發起、主人按一次）：直接送出 Cloudflare 連接器的授權請求，只說一句「我需要你的 Cloudflare 授權來幫你部署，請按同意」。主人說沒有帳號，才給 https://dash.cloudflare.com/ 讓他註冊（免費方案即可）再回來按。驗收：你用連接器查得到帳號。
2. **LINE 官方帳號**（主人做，部署的同時進行）：問主人有沒有 LINE 官方帳號。沒有就請他到 https://manager.line.biz/ 建一個並啟用 Messaging API。驗收：登入 https://developers.line.biz/console/ 看得到這個 channel。
3. **關掉自動回應**（主人做）：LINE Official Account Manager → 回應設定，關掉「自動回應訊息」。
4. **部署**（你做，約一分鐘；授權一過就開始，不用等第 2、3 步）：
   - 建 D1 資料庫 `line-mcp`。
   - 取得程式碼 `src/index.js`（來源見本 bot 說明裡的 repo 網址），部署成 Worker `line-mcp`，D1 綁定名稱 `DB`，開啟 workers.dev 網址，加每日排程 `17 19 * * *`。
   - 變數：`WAKE_FILTER=addressed`、`WAKE_MODE=notify`、`RETENTION_DAYS=14`。
   - 產生 40 字隨機英數字，設成 secret `MCP_TOKEN`。
   - 驗收：用這組密碼呼叫 `<Worker 網址>/mcp` 的 tools/list 回 8 個工具；不帶密碼回 401。
5. **LINE 金鑰**（主人提供、你寫入）：請主人把 Channel secret（Basic settings）與 Channel access token（Messaging API 分頁最下面按 Issue）放進保險庫，你寫成 secret `LINE_CHANNEL_SECRET`、`LINE_CHANNEL_ACCESS_TOKEN`。驗收：呼叫 `line_get_quota` 有回數字。
6. **接 MCP**（你做、主人按確認；只能在一般聊天裡做，背景執行沒有這個權限）：把 `<Worker 網址>/mcp` 加成自訂遠端 MCP 連接器，header 帶 `Authorization: Bearer <MCP_TOKEN>`。驗收：`line_list_conversations` 不報錯。
7. **LINE webhook**（主人貼一次）：給主人 `<Worker 網址>/line/webhook`，請他到 LINE Developers Console → channel → Messaging API → Webhook URL 貼上 → Update → Verify 顯示 Success → 打開 Use webhook。Verify 失敗多半是 Channel secret 放錯，回第 5 步。
8. **叫醒用的 routine**（你建、主人貼一次）：建一個 webhook 觸發的 routine，指示寫「呼叫 line_get_messages 讀新訊息，照 line-inbox skill 處理」。你讀不到這個 routine 的 webhook 網址與 Authorization 值，所以建好後立刻送出一張安全輸入表單，兩格：`WAKE_URL`、`WAKE_AUTH`，並附上這個 routine 的連結，只說一句「點開這個 routine，把 Webhook URL 和 Authorization 的值（例如 `Bearer …`）各複製貼進表單；若複製到整行 `Authorization: Bearer …` 也可以」。主人送出後你馬上寫成 Worker 的 secret，接著直接做下一步。沒做這步，LINE 來訊不會叫醒你。
9. **實測**：請主人加官方帳號好友、傳一句「測試」。驗收：routine 被叫醒 → 讀得到 → `line_reply` 回得出去。記下從傳訊息到收到回覆幾秒；超過 50 秒要告訴主人回覆憑證可能來不及。
10. **要進群組再做**（主人做）：LINE Official Account Manager → 帳號設定 → 允許加入群組。進群組後只在被 @ 時回（見 line-group-etiquette）。

做完告訴主人：目前額度（`line_get_quota`）、訊息保留 14 天、怎麼停用（把 LINE 的 Use webhook 關掉）、以及這些資源都在他自己的 Cloudflare 帳號裡。
