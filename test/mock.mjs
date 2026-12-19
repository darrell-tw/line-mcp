// Local stand-in for api.line.me and for the agent wake webhook. Test use only.
// Every request is appended to the log file given as argv[2].
import http from "node:http";
import fs from "node:fs";

const logFile = process.argv[2];
http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    fs.appendFileSync(logFile, JSON.stringify({ method: req.method, url: req.url, auth: req.headers.authorization, body }) + "\n");
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/v2/bot/message/reply" && body.includes("EXPIRED")) {
      res.statusCode = 400;
      return res.end(JSON.stringify({ message: "Invalid reply token" }));
    }
    if (req.url.endsWith("/summary")) return res.end(JSON.stringify({ groupName: "測試群組（假）" }));
    if (req.url.includes("/member/") || req.url.includes("/profile/")) return res.end(JSON.stringify({ displayName: "測試人員（假）" }));
    if (req.url.endsWith("/quota")) return res.end(JSON.stringify({ type: "limited", value: 200 }));
    if (req.url.endsWith("/consumption")) return res.end(JSON.stringify({ totalUsage: 3 }));
    res.end("{}");
  });
}).listen(8799, "127.0.0.1", () => console.log("mock on 8799"));
