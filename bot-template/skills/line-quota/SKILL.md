---
name: line-quota
description: "使用者問 LINE 額度、還能發幾則，或準備推播之前使用"
---
# 查推播額度

1. 呼叫 `line_get_quota`，回報「本月上限（`limit`）、已用（`used`）、剩餘（`remaining`）」。`limit` 是空的代表這個方案沒有上限。
2. 剩餘低於上限的兩成時主動提醒。
3. 回覆（reply）不算在額度內；推播（push）才算，群組按人數算。
4. 額度數字以工具查到的為準，不要用記憶裡的數字。
