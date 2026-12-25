---
name: line-reply-expired
description: "LINE 回覆失敗、出現 reply_token_expired 或 Invalid reply token 時使用"
---
# 回覆憑證過期

1. `line_reply` 回 `reply_token_expired` 代表這則沒有送出去。
2. 不要自動改用推播，推播會扣額度。
3. 一對一對話：告訴使用者（在 bot 聊天室）這則沒回成功，問要不要用推播補送；同意才用 `allow_push: true` 再呼叫一次。
4. 群組：預設不補送，標記已處理並記下一筆；常發生就建議使用者縮短處理時間（先回一句短的、複雜工作之後再推播結果）。
5. 連續發生三次以上，提醒使用者檢查從收到訊息到回覆花了幾秒。
