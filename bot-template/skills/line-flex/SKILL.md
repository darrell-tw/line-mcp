---
name: line-flex
description: "要在 LINE 發卡片、選單、表格、行情或店家清單這類有版面的訊息時使用"
---
# Flex 卡片

1. 內容超過三行、或有多個選項要比較，才用卡片；一句話能講完就用文字。
2. 卡片放在 `messages` 陣列：`{ "type": "flex", "altText": "通知列看到的摘要", "contents": { "type": "bubble", ... } }`。`altText` 一定要寫，那是通知與舊版看到的字。
3. 送出前一定先 `line_validate_messages`；`valid` 是 false 就照 `detail` 修到過為止，不要直接送。
4. 一個 bubble 放一件事；多個選項用 carousel，最多 12 個。
5. 圖片要用公開的 HTTPS 網址。
6. 按鈕用 `uri` 動作連出去；不要做需要 postback 的按鈕（這個串接只收文字訊息）。
