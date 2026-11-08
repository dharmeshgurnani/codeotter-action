// CodeOtter Review: sends this workflow's pull_request / issue_comment event to the repository's own CodeOtter server,
// signed like a GitHub webhook (X-Hub-Signature-256). The server checks the signature, re-reads the PR from GitHub and
// reviews it through its queue. The secret never leaves the runner; only the HMAC does. No dependencies.
import { createHmac } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";

const env = process.env;
const input = (name) => (env[`INPUT_${name.toUpperCase()}`] || "").trim();
const log = (level, msg) => console.log(level ? `::${level}::${msg}` : msg);
const output = (k, v) => env.GITHUB_OUTPUT && appendFileSync(env.GITHUB_OUTPUT, `${k}=${v}\n`);
const fail = (msg) => { log("error", msg); process.exit(1); };

// workflow event -> the webhook event CodeOtter routes; pull_request_target carries the pull_request payload
const EVENTS = { pull_request: "pull_request", pull_request_target: "pull_request", issue_comment: "issue_comment" };
const CONFIG_FILES = ["codeotter.yml", ".codeotter.yml", ".github/codeotter.yml"];

// `url:` from codeotter.yml. Read from the default branch through the API, never from the PR's head, so a pull request
// cannot point the signed delivery at a server of its choosing.
async function configuredUrl(payload) {
  const repo = env.GITHUB_REPOSITORY;
  const ref = payload.repository?.default_branch;
  const token = input("token");
  for (const file of CONFIG_FILES) {
    const r = await fetch(`${env.GITHUB_API_URL || "https://api.github.com"}/repos/${repo}/contents/${file}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`, {
      headers: { accept: "application/vnd.github.raw+json", "user-agent": "codeotter-action", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(10000),
    });
    if (r.status === 404) continue;
    if (!r.ok) fail(`Reading ${file}: GitHub returned ${r.status}`);
    const m = /^url\s*:\s*["']?([^"'\s#]+)["']?\s*(?:#.*)?$/m.exec(await r.text());
    if (!m) fail(`${file} has no url: line`);
    return m[1];
  }
  return "";
}

const event = EVENTS[env.GITHUB_EVENT_NAME];
if (!event) { log("notice", `CodeOtter: ${env.GITHUB_EVENT_NAME} is not a pull request event; nothing sent`); output("status", "skipped"); process.exit(0); }
const raw = readFileSync(env.GITHUB_EVENT_PATH);
const payload = JSON.parse(raw.toString("utf8"));
if (event === "issue_comment" && !payload.issue?.pull_request) { log("notice", "CodeOtter: comment is not on a pull request; nothing sent"); output("status", "skipped"); process.exit(0); }

const secret = input("secret");
if (!secret) fail("No secret. Add the repository secret CODEOTTER_SECRET. Pull requests from forks get no secrets under on: pull_request; use on: pull_request_target.");
const base = input("url") || (await configuredUrl(payload));
if (!base) fail(`No server URL: set the url input or add url: to ${CONFIG_FILES[0]} on the default branch`);
let server;
try { server = new URL(base); } catch { fail(`Bad server URL: ${base}`); }
if (server.protocol !== "https:" && server.protocol !== "http:") fail(`Bad server URL: ${base}`);
if (server.protocol === "http:") log("warning", `CodeOtter: ${server.origin} is plain http`);

const endpoint = `${server.origin}${server.pathname.replace(/\/+$/, "")}/webhooks/github`;
const res = await fetch(endpoint, {
  method: "POST",
  redirect: "manual", // a redirect would resend the delivery somewhere else
  headers: {
    "content-type": "application/json",
    "user-agent": "codeotter-action",
    "x-github-event": event,
    "x-github-delivery": `action-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT || 1}`,
    "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`,
  },
  body: raw,
  signal: AbortSignal.timeout(30000),
}).catch((e) => fail(`${server.origin} unreachable: ${e.cause?.code || e.message}`));
const text = await res.text();
let reply = {};
try { reply = JSON.parse(text); } catch {}
if (res.status === 401) fail(`${server.origin} rejected the signature: CODEOTTER_SECRET does not match the Action secret in CodeOtter`);
if (res.status >= 300) fail(`${server.origin} answered ${res.status}${reply.error ? `: ${reply.error}` : ""}`);
log("notice", `CodeOtter: queued on ${server.host}`);
output("status", "queued");
