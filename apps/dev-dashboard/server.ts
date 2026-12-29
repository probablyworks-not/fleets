import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { Bench } from "./bench.ts";

const bench = new Bench();
const token = randomBytes(32).toString("hex");
const port = Number(process.env.FLOCK_DASHBOARD_PORT ?? 4177);
if (!Number.isSafeInteger(port) || port < 1024 || port > 65535)
  throw new Error("Invalid dashboard port");
const host = "127.0.0.1:" + port;
const origin = "http://" + host;
const html = readFileSync(
  new URL("./index.html", import.meta.url),
  "utf8",
).replace("__SESSION_TOKEN__", token);
const assets: Record<string, { type: string; body: string }> = {
  "/": { type: "text/html; charset=utf-8", body: html },
  "/style.css": {
    type: "text/css; charset=utf-8",
    body: readFileSync(new URL("./style.css", import.meta.url), "utf8"),
  },
  "/app.js": {
    type: "text/javascript; charset=utf-8",
    body: readFileSync(new URL("./app.js", import.meta.url), "utf8"),
  },
};
const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none';script-src 'self';style-src 'self';connect-src 'self';frame-ancestors 'none';base-uri 'none';form-action 'none'",
  );
  const json = (code: number, data: unknown) => {
    res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(data));
  };
  if (req.headers.host !== host) {
    json(403, { error: "Use the explicit local dashboard address" });
    return;
  }
  if (req.headers.origin && req.headers.origin !== origin) {
    json(403, { error: "Cross-origin request rejected" });
    return;
  }
  if (req.method === "GET" && req.url && assets[req.url]) {
    const asset = assets[req.url]!;
    res.writeHead(200, { "Content-Type": asset.type });
    res.end(asset.body);
    return;
  }
  if (req.method === "GET" && req.url === "/api/state") {
    json(200, bench.snapshot());
    return;
  }
  if (req.method === "POST" && req.url === "/api/action") {
    if (
      req.headers.origin !== origin ||
      req.headers["x-flock-session"] !== token ||
      req.headers["content-type"] !== "application/json"
    ) {
      json(403, { error: "Local dashboard action authorization failed" });
      return;
    }
    try {
      let body = "";
      for await (const chunk of req) {
        body += chunk.toString();
        if (body.length > 1024) {
          json(413, { error: "Request too large" });
          return;
        }
      }
      const data = JSON.parse(body);
      if (
        !data ||
        Object.keys(data).length !== 1 ||
        typeof data.action !== "string"
      ) {
        json(400, { error: "Expected an allowed fixture action" });
        return;
      }
      if (!bench.start(data.action)) {
        json(409, { error: "Action unavailable in the current fixture state" });
        return;
      }
      json(202, { accepted: true });
      return;
    } catch {
      json(400, { error: "Invalid request" });
      return;
    }
  }
  json(404, { error: "Not found" });
});
server.on("error", (error) => {
  bench.close();
  console.error("Dashboard could not start:", error.message);
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () =>
  console.log(
    "Flock developer test bench: " +
      origin +
      "\nDisposable fixture only. Ctrl-C to stop.",
  ),
);
function shutdown() {
  server.close(() => {
    bench.close();
    process.exitCode = 0;
  });
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
