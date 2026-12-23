// End-to-end check against `wrangler dev` (port 8787) and test/mock.mjs (port 8799).
// Usage: node test/e2e.mjs <mock log file>
import crypto from "node:crypto";
import fs from "node:fs";

const BASE = "http://127.0.0.1:8787";
const SECRET = "test-channel-secret";
const TOKEN = "test-mcp-token";
const logFile = process.argv[2];
let failed = 0;
const check = (name, cond, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond ? "" : "  " + extra}`);
  if (!cond) failed++;
};

async function webhook(events, { badSig = false } = {}) {
  const body = JSON.stringify({ destination: "Ubot", events });
  const sig = crypto.createHmac("sha256", badSig ? "wrong" : SECRET).update(body).digest("base64");
  return fetch(BASE + "/line/webhook", { method: "POST", headers: { "x-line-signature": sig }, body });
}
let rpcId = 0;
async function mcp(method, params, { token = TOKEN, path = "/mcp", notify = false } = {}) {
  const res = await fetch(BASE + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", ...(notify ? {} : { id: ++rpcId }), method, params }),
  });
  const text = await res.text();
  return { status: res.status, data: text ? JSON.parse(text) : null };
}
const call = async (name, args = {}) => {
  const r = await mcp("tools/call", { name, arguments: args });
  const c = r.data.result;
  return { isError: !!c.isError, value: c.isError ? c.content[0].text : JSON.parse(c.content[0].text) };
};
const ev = (id, text, { group = true, mention = false, token = "tok-" + id } = {}) => ({
  type: "message", webhookEventId: id, timestamp: Date.now(), replyToken: token,
  source: group ? { type: "group", groupId: "Cgroup1", userId: "Uuser1" } : { type: "user", userId: "Uuser1" },
  message: { id: "m" + id, type: "text", text, quoteToken: "qt-" + id, ...(mention ? { mention: { mentionees: [{ index: 0, length: 4, type: "user", userId: "Ubot", isSelf: true }] } } : {}) },
});
const mockLog = () => fs.readFileSync(logFile, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));

const run = Date.now().toString(36);
const A = `evA-${run}`, B = `evB-${run}`, C = `evC-${run}`;

check("webhook with bad signature gives 401", (await webhook([ev(A, "x")], { badSig: true })).status === 401);
check("webhook with good signature gives 200", (await webhook([ev(A, "@bot 幫我找餐廳", { mention: true }), ev(B, "只是聊天")])).status === 200);
await webhook([ev(A, "@bot 幫我找餐廳", { mention: true })]); // redelivery
await webhook([ev(C, "過期的那則", { group: false, token: "EXPIRED" })]);
await new Promise((r) => setTimeout(r, 500));
const wakes = mockLog().filter((l) => l.url === "/wake");
check("wake webhook called with the raw LINE body and auth", wakes.length >= 2 && wakes[0].auth === "Bearer wake-test" && wakes[0].body.includes(A), JSON.stringify(wakes).slice(0, 300));

check("MCP without token gives 401", (await mcp("tools/list", {}, { token: null })).status === 401);
check("MCP with wrong token gives 401", (await mcp("tools/list", {}, { token: "nope" })).status === 401);
check("MCP token in path works", (await mcp("tools/list", {}, { token: null, path: "/mcp/" + TOKEN })).status === 200);
const init = await mcp("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "0" } });
check("initialize echoes protocol and names the server", init.data.result.protocolVersion === "2025-06-18" && init.data.result.serverInfo.name === "line-mcp");
check("notification gives 202", (await mcp("notifications/initialized", {}, { notify: true })).status === 202);
const tools = await mcp("tools/list", {});
check("tools/list has 9 tools", tools.data.result.tools.length === 9);
check("tools/list includes line_setup_check", tools.data.result.tools.some((t) => t.name === "line_setup_check"));
check("unknown method gives -32601", (await mcp("nope/nope", {})).data.error.code === -32601);

let r = await call("line_get_messages");
const mine = r.value.messages.filter((m) => [A, B, C].includes(m.id));
check("3 pending messages, no duplicate from redelivery", mine.length === 3, JSON.stringify(r.value).slice(0, 400));
const a = mine.find((m) => m.id === A), b = mine.find((m) => m.id === B), c = mine.find((m) => m.id === C);
check("mention is addressed, chatter is not, 1:1 is addressed", a.addressed && !b.addressed && c.addressed);
check("names resolved through LINE API", a.conversation_name === "測試群組（假）" && a.sender_name === "測試人員（假）", JSON.stringify(a));
r = await call("line_get_messages", { only_addressed: true });
check("only_addressed hides chatter", !r.value.messages.some((m) => m.id === B));

r = await call("line_reply", { message_id: A, text: "推薦三間（測試）" });
check("reply uses the reply token", r.value.via === "reply", JSON.stringify(r));
let sent = mockLog().filter((l) => l.url === "/v2/bot/message/reply").pop();
check("reply call carries token and text, with the channel token as auth", sent.body.includes("tok-" + A) && sent.body.includes("推薦三間") && sent.auth === "Bearer test-line-token");
r = await call("line_reply", { message_id: C, text: "晚一點才回（測試）" });
check("expired reply token fails by default and sends nothing", r.isError && r.value.startsWith("reply_token_expired"), JSON.stringify(r));
r = await call("line_get_messages");
check("message stays pending after a failed reply", r.value.messages.some((m) => m.id === C));
r = await call("line_reply", { message_id: C, text: "晚一點才回（測試）", allow_push: true });
check("with allow_push the answer goes by push", r.value.via === "push", JSON.stringify(r));
sent = mockLog().filter((l) => l.url === "/v2/bot/message/push").pop();
check("push goes to the right conversation", JSON.parse(sent.body).to === "Uuser1");
r = await call("line_reply", { message_id: A, text: "第二次回同一則", allow_push: true });
check("second answer to the same message goes by push", r.value.via === "push");
check("reply quoted the incoming message", mockLog().filter((l) => l.url === "/v2/bot/message/reply" && l.body.includes("tok-" + A)).pop().body.includes("qt-" + A));
check("push carries no quote token", !sent.body.includes("quoteToken"));
r = await call("line_push", { to: "Cgroup1", text: "排程推播（測試）", idempotency_key: "k-" + run });
const r2 = await call("line_push", { to: "Cgroup1", text: "排程推播（測試）", idempotency_key: "k-" + run });
check("same idempotency_key sends once", r.value.ok && !r.value.skipped && r2.value.skipped === true && mockLog().filter((l) => l.body.includes("排程推播")).length === 1);
r = await call("line_validate_messages", { messages: [{ type: "text", text: "x" }] });
check("validate returns valid", r.value.valid === true);
const D = `evD-${run}`, E = `evE-${run}`, F = `evF-${run}`;
await webhook([{ ...ev(D, "三寶 今天台股怎樣"), message: { id: "m" + D, type: "text", text: "三寶 今天台股怎樣", quoteToken: "qt-" + D, quotedMessageId: "m" + B } }]);
await webhook([{ ...ev(E, "不在名單的群組"), source: { type: "group", groupId: "Cother", userId: "Uuser1" } }]);
r = await call("line_get_messages", { status: "all" });
const d = r.value.messages.find((m) => m.id === D);
check("keyword makes a group message addressed, with quoted text", d && d.addressed && d.quoted_text === "只是聊天", JSON.stringify(d));
check("group outside ALLOWED_GROUPS is not stored", !r.value.messages.some((m) => m.id === E));
await call("line_mark_handled", { message_ids: [D] });
r = await call("line_mark_handled", { message_ids: [B] });
check("mark_handled marks 1", r.value.marked === 1);
r = await call("line_get_messages");
check("nothing of this run is pending any more", !r.value.messages.some((m) => [A, B, C].includes(m.id)));
r = await call("line_push", { to: "Cgroup1", messages: [{ type: "flex", altText: "卡片", contents: { type: "bubble" } }] });
check("push accepts a raw Flex message", r.value.ok === true);
r = await call("line_get_history", { conversation_id: "Cgroup1" });
check("history has incoming and outgoing", r.value.history.some((h) => h.direction === "in") && r.value.history.some((h) => h.direction === "out" && h.text === "[flex]"));
r = await call("line_list_conversations");
check("conversations lists group and user", r.value.conversations.some((x) => x.conversation_id === "Cgroup1") && r.value.conversations.some((x) => x.conversation_id === "Uuser1"));
r = await call("line_get_quota");
check("quota returns limit, used and remaining", r.value.limit === 200 && r.value.used === 3 && r.value.remaining === 197);
const J = `evJ-${run}`;
await webhook([{ type: "join", webhookEventId: J, timestamp: Date.now(), replyToken: "tok-" + J, source: { type: "group", groupId: "Cgroup1" } }]);
r = await call("line_get_messages");
const j = r.value.messages.find((m) => m.id === J);
check("join event lands in the inbox as an addressed notice", j && j.type === "join" && j.addressed, JSON.stringify(j));
await call("line_mark_handled", { message_ids: [J] });
r = await call("line_reply", { message_id: "nope", text: "x" });
check("unknown message id is a tool error, not a crash", r.isError);
r = await call("line_push", { to: "Cgroup1" });
check("push without content is a tool error", r.isError);

console.log(failed ? `\n${failed} FAILED` : "\nALL PASS");
process.exit(failed ? 1 : 0);
