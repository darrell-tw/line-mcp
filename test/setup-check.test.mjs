// Unit tests for line_setup_check. Usage: node test/setup-check.test.mjs
import worker, { runLineSetupCheck } from "../src/index.js";

const SECRET = "channel-secret-value";
const TOKEN = "channel-access-token-value";
const WAKE_URL = "https://wake.example.test/hook";
const WAKE_AUTH = "wake-auth-secret";
const MCP_TOKEN = "mcp-token-value";
const ORIGIN = "https://line-mcp.example.test";
const WEBHOOK = `${ORIGIN}/line/webhook`;

let failed = 0;
const check = (name, cond, extra = "") => {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${cond ? "" : "  " + extra}`);
  if (!cond) failed++;
};

const envOf = (over = {}) => ({
  LINE_CHANNEL_SECRET: SECRET,
  LINE_CHANNEL_ACCESS_TOKEN: TOKEN,
  WAKE_URL,
  WAKE_AUTH,
  MCP_TOKEN,
  LINE_API_BASE: "https://api.line.me",
  ...over,
});

function jsonRes(status, data) {
  return new Response(data === undefined ? "" : JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function installFetch(handler) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const rec = {
      url: String(url),
      method: (init.method || "GET").toUpperCase(),
      headers: init.headers || {},
      body: init.body ? String(init.body) : "",
    };
    calls.push(rec);
    return handler(rec);
  };
  return {
    calls,
    restore() { globalThis.fetch = original; },
  };
}

function defaultLineHandler(rec) {
  if (rec.url === WAKE_URL) return jsonRes(200, { ok: true });
  if (rec.url.endsWith("/v2/bot/message/quota")) return jsonRes(200, { type: "limited", value: 200 });
  if (rec.method === "PUT" && rec.url.endsWith("/v2/bot/channel/webhook/endpoint")) return jsonRes(200, {});
  if (rec.method === "GET" && rec.url.endsWith("/v2/bot/channel/webhook/endpoint")) {
    return jsonRes(200, { endpoint: WEBHOOK, active: true });
  }
  if (rec.url.endsWith("/v2/bot/channel/webhook/test")) {
    return jsonRes(200, { success: true, timestamp: "2026-12-23T00:00:00.000Z", statusCode: 200, reason: "OK", detail: "200" });
  }
  return jsonRes(500, { message: "unexpected " + rec.url });
}

function leaked(result) {
  const text = JSON.stringify(result);
  return [SECRET, TOKEN, WAKE_URL, WAKE_AUTH, MCP_TOKEN, `Bearer ${WAKE_AUTH}`].filter((v) => text.includes(v));
}

{
  const mock = installFetch(defaultLineHandler);
  try {
    const result = await runLineSetupCheck(envOf(), {}, ORIGIN);
    check("happy path ok", result.ok === true, JSON.stringify(result));
    check("happy path secrets are booleans", result.secrets.LINE_CHANNEL_SECRET === true
      && result.secrets.LINE_CHANNEL_ACCESS_TOKEN === true
      && result.secrets.WAKE_URL === true
      && result.secrets.WAKE_AUTH === true);
    check("happy path token_check", result.token_check.ok === true && result.token_check.status === 200);
    check("happy path webhook_set", result.webhook_set.ok === true);
    check("happy path webhook_endpoint", result.webhook_endpoint.endpoint === WEBHOOK && result.webhook_endpoint.active === true);
    check("happy path webhook_test", result.webhook_test.ok === true && result.webhook_test.success === true);
    check("happy path wake_check", result.wake_check.configured === true && result.wake_check.ok === true && result.wake_check.status === 200);
    check("happy path issues empty", Array.isArray(result.issues) && result.issues.length === 0);
    check("happy path leaks no secrets", leaked(result).length === 0, leaked(result).join(","));

    const put = mock.calls.find((c) => c.method === "PUT" && c.url.endsWith("/webhook/endpoint"));
    check("PUT uses origin webhook URL", put && JSON.parse(put.body).endpoint === WEBHOOK, put && put.body);
    check("PUT uses channel access token", put && put.headers.Authorization === `Bearer ${TOKEN}`);

    const test = mock.calls.find((c) => c.url.endsWith("/webhook/test"));
    check("webhook test posts the same endpoint", test && JSON.parse(test.body).endpoint === WEBHOOK);

    const wake = mock.calls.find((c) => c.url === WAKE_URL);
    const wakeBody = wake ? JSON.parse(wake.body) : {};
    check("wake ping body", wakeBody.ping === true && wakeBody.new_messages === 0 && wakeBody.source === "line-mcp");
    check("bare WAKE_AUTH is sent as Bearer", wake && wake.headers.Authorization === `Bearer ${WAKE_AUTH}`);
  } finally {
    mock.restore();
  }
}

{
  const mock = installFetch(defaultLineHandler);
  try {
    const result = await runLineSetupCheck(envOf({ LINE_CHANNEL_SECRET: "" }), {}, ORIGIN);
    check("missing channel secret is reported", result.ok === false && result.secrets.LINE_CHANNEL_SECRET === false);
    check("missing channel secret issue", result.issues.some((s) => s.includes("LINE_CHANNEL_SECRET")));
    check("missing channel secret leaks nothing", leaked(result).length === 0);
  } finally {
    mock.restore();
  }
}

{
  const mock = installFetch((rec) => {
    if (rec.url.endsWith("/v2/bot/message/quota")) return jsonRes(401, { message: "invalid token" });
    return defaultLineHandler(rec);
  });
  try {
    const result = await runLineSetupCheck(envOf(), {}, ORIGIN);
    check("bad access token fails", result.ok === false && result.token_check.ok === false && result.token_check.status === 401);
    check("bad access token skips webhook set", result.webhook_set.skipped === true);
    check("bad access token issue", result.issues.some((s) => s.includes("access token")));
    check("bad access token leaks nothing", leaked(result).length === 0, leaked(result).join(","));
    check("bad access token does not PUT webhook", !mock.calls.some((c) => c.method === "PUT"));
  } finally {
    mock.restore();
  }
}

{
  const mock = installFetch((rec) => {
    if (rec.method === "GET" && rec.url.endsWith("/webhook/endpoint")) {
      return jsonRes(200, { endpoint: WEBHOOK, active: false });
    }
    return defaultLineHandler(rec);
  });
  try {
    const result = await runLineSetupCheck(envOf(), {}, ORIGIN);
    check("Use webhook off fails", result.ok === false && result.webhook_endpoint.active === false);
    check("Use webhook off issue", result.issues.some((s) => s.includes("Use webhook")));
  } finally {
    mock.restore();
  }
}

{
  const mock = installFetch((rec) => {
    if (rec.url.endsWith("/webhook/test")) {
      return jsonRes(200, { success: false, statusCode: 401, reason: "Unauthorized", detail: "401" });
    }
    return defaultLineHandler(rec);
  });
  try {
    const result = await runLineSetupCheck(envOf(), {}, ORIGIN);
    check("webhook test 401 fails", result.ok === false && result.webhook_test.success === false);
    check("webhook test 401 points at channel secret", result.issues.some((s) => s.includes("LINE_CHANNEL_SECRET")));
    check("webhook test 401 leaks nothing", leaked(result).length === 0);
  } finally {
    mock.restore();
  }
}

{
  const mock = installFetch(defaultLineHandler);
  try {
    const result = await runLineSetupCheck(envOf({ WAKE_URL: "" }), {}, ORIGIN);
    check("missing WAKE_URL", result.ok === false && result.wake_check.configured === false);
    check("missing WAKE_URL issue", result.issues.some((s) => s.includes("WAKE_URL")));
    check("missing WAKE_URL does not fetch wake", !mock.calls.some((c) => c.url === WAKE_URL));
  } finally {
    mock.restore();
  }
}

{
  const mock = installFetch((rec) => {
    if (rec.url === WAKE_URL) return jsonRes(401, { error: "unauthorized" });
    return defaultLineHandler(rec);
  });
  try {
    const result = await runLineSetupCheck(envOf(), {}, ORIGIN);
    check("wake 401 fails", result.ok === false && result.wake_check.ok === false && result.wake_check.status === 401);
    check("wake 401 issue", result.issues.some((s) => s.includes("Wake check failed")));
    check("wake 401 leaks nothing", leaked(result).length === 0);
  } finally {
    mock.restore();
  }
}

{
  const mock = installFetch((rec) => {
    if (rec.url === WAKE_URL) throw new Error(`connect failed to ${WAKE_URL} with ${WAKE_AUTH}`);
    return defaultLineHandler(rec);
  });
  try {
    const result = await runLineSetupCheck(envOf(), {}, ORIGIN);
    check("wake fetch error fails", result.ok === false && result.wake_check.ok === false);
    check("wake fetch error redacts URL and auth", leaked(result).length === 0, JSON.stringify(result));
    check("wake fetch error still reports failure", result.issues.some((s) => s.includes("Wake check failed")));
  } finally {
    mock.restore();
  }
}

{
  const mock = installFetch(defaultLineHandler);
  try {
    const override = "https://custom.example.test/line/webhook";
    const result = await runLineSetupCheck(envOf(), {
      webhook_url: override,
      set_webhook: true,
      test_webhook: true,
      test_wake: false,
    }, ORIGIN);
    const put = mock.calls.find((c) => c.method === "PUT");
    check("webhook_url override is used", put && JSON.parse(put.body).endpoint === override);
    check("test_wake false skips wake", result.wake_check.skipped === true && !mock.calls.some((c) => c.url === WAKE_URL));
  } finally {
    mock.restore();
  }
}

{
  const mock = installFetch((rec) => {
    if (rec.method === "GET" && rec.url.endsWith("/webhook/endpoint")) {
      return jsonRes(200, { endpoint: WEBHOOK, active: true });
    }
    return defaultLineHandler(rec);
  });
  try {
    const result = await runLineSetupCheck(envOf(), { set_webhook: false }, ORIGIN);
    check("set_webhook false skips PUT", result.webhook_set.skipped === true && !mock.calls.some((c) => c.method === "PUT"));
    check("set_webhook false still tests webhook", result.webhook_test.ok === true);
  } finally {
    mock.restore();
  }
}

{
  const mock = installFetch(defaultLineHandler);
  try {
    const result = await runLineSetupCheck(envOf({ WAKE_AUTH: "Authorization: Bearer wake-auth-secret" }), {}, ORIGIN);
    const wake = mock.calls.find((c) => c.url === WAKE_URL);
    check("pasted Authorization header is normalized", wake && wake.headers.Authorization === "Bearer wake-auth-secret");
    check("normalized wake still ok", result.ok === true);
  } finally {
    mock.restore();
  }
}

{
  const mock = installFetch(defaultLineHandler);
  try {
    const res = await worker.fetch(new Request(`${ORIGIN}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${MCP_TOKEN}` },
      body: JSON.stringify({
        jsonrpc: "2.0", id: 1, method: "tools/call",
        params: { name: "line_setup_check", arguments: {} },
      }),
    }), envOf(), {});
    const payload = await res.json();
    const result = JSON.parse(payload.result.content[0].text);
    const put = mock.calls.find((c) => c.method === "PUT");
    check("MCP call succeeds", res.status === 200 && result.ok === true, JSON.stringify(payload));
    check("MCP derives webhook URL from request origin", put && JSON.parse(put.body).endpoint === WEBHOOK);
    check("MCP output leaks no secrets", leaked(result).length === 0, leaked(result).join(","));
  } finally {
    mock.restore();
  }
}

{
  const mock = installFetch(defaultLineHandler);
  try {
    const res = await worker.fetch(new Request(`${ORIGIN}/mcp`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${MCP_TOKEN}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
    }), envOf(), {});
    const payload = await res.json();
    const names = payload.result.tools.map((t) => t.name);
    check("tools/list includes line_setup_check", names.includes("line_setup_check") && names.length === 9, names.join(","));
  } finally {
    mock.restore();
  }
}

console.log(failed ? `\n${failed} FAILED` : "\nALL PASS");
process.exit(failed ? 1 : 0);
