#!/usr/bin/env node
// TeckyTalkAI "8 GB laptop" benchmark runner (owner 2026-12-07). Local only, EUR 0: llama.cpp on the owner's laptop.
// Measures one GGUF model the same way every time and appends it to the leaderboard:
//  - speed: llama-bench, prompt 512 + generation 128 tokens at context depths 0 / 4k / 32k (2 repetitions each);
//  - memory: peak VRAM (nvidia-smi, minus what was in use before) and peak RAM of the llama process (tasklist);
//  - tasks (llama-server, temperature 0): 3 JavaScript functions run against unit tests, a 70-word summary checked for
//    5 facts, 3 tool-calling cases. Scores are computed by code (lib.mjs), never by an AI judge.
//  - optional API reference (--ref <openrouter model>): the same tasks through OpenRouter, only if OPENROUTER_API_KEY
//    is set (run with: node --env-file=.env.local scripts/tecky-bench/run.mjs ...). Costs a few cents.
//
// Usage (stop the Jarvis voice and the llama router first, they hold the GPU):
//   node scripts/tecky-bench/run.mjs --model <models>/qwen4-35b-a3b/UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf \
//     --name "Qwen4-35B-A3B" --quant UD-IQ4_XS --bench "-ncmoe 99" --server "--cpu-moe"
// Options: --depths 0,4096,32768  --ctx 16384  --port 8090  --llama <dir with llama-bench.exe>  --out <dir>
//          --skip-speed  --skip-tasks  --ref <openrouter model id>  --force (run even if the GPU is busy)
//          --no-think (ask the chat template to skip the reasoning phase; written in the settings column)
// Every task gets the same token budget (TASK_MAX_TOKENS): a reasoning model spends part of it thinking, which is fair.
import { spawn, spawnSync } from "node:child_process";
import { runModelCode } from "./sandbox.mjs";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CODE_SYSTEM, CODE_TASKS, SUITE_VERSION, SUMMARY_PROMPT, TOOL_CASES, TOOLS, LEADERBOARD_COLUMNS,
  extractCode, leaderboardMarkdown, leaderboardRow, parseBench, parseCsv, scoreSummary, scoreToolCall, stripThinking, taskScore, tasklistMiB,
} from "./lib.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

const VALUE_KEYS = new Set(["model", "name", "quant", "bench", "server", "depths", "ctx", "port", "llama", "out", "ref"]);
function args(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    // --bench / --server carry llama.cpp flags that start with "--" themselves: always take the next word.
    const takesValue = VALUE_KEYS.has(key);
    if (next === undefined || (!takesValue && next.startsWith("--"))) out[key] = true;
    else { out[key] = next; i++; }
  }
  return out;
}

const opt = args(process.argv.slice(2));
if (!opt.model || !opt.name) {
  console.error("Usage: node scripts/tecky-bench/run.mjs --model <file.gguf> --name <model name> [--quant Q] [--bench \"-ncmoe 99\"] [--server \"--cpu-moe\"] [--ref <openrouter model>]");
  process.exit(2);
}
const LLAMA = path.resolve(String(opt.llama || "<llama.cpp build>"));
const OUT = path.resolve(String(opt.out || "<out>"));
const DEPTHS = String(opt.depths || "0,4096,32768").split(",").map((d) => Number(d.trim())).filter((d) => Number.isFinite(d) && d >= 0);
const CTX = Number(opt.ctx || 16384);
const PORT = Number(opt.port || 8090);
const split = (s) => (typeof s === "string" && s.trim() ? s.trim().split(/\s+/) : []);
const BENCH_EXTRA = split(opt.bench);
const SERVER_EXTRA = split(opt.server);
const NO_THINK = Boolean(opt["no-think"]);
const TASK_MAX_TOKENS = 2048;
const exe = (name) => path.join(LLAMA, `${name}.exe`);
const date = new Date().toISOString().slice(0, 10);
const slug = `${date}-${String(opt.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
const runDir = path.join(OUT, slug);
mkdirSync(runDir, { recursive: true });
const log = (...m) => console.log(`[tecky-bench ${new Date().toISOString().slice(11, 19)}]`, ...m);

// ---- hardware and GPU guard ----
// llama.cpp reads LLAMA_API_KEY / LLAMA_ARG_* from the environment: with .env.local loaded (for --ref) the local
// server demanded a key and every task got HTTP 401 (run 2026-12-07 19:56). The local tools never see them.
const llamaEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^LLAMA_(API_KEY|ARG_)/.test(k)));
const sh = (cmd, a) => spawnSync(cmd, a, { encoding: "utf8", windowsHide: true });
const gpuUsedMiB = () => Number((sh("nvidia-smi", ["--query-gpu=memory.used", "--format=csv,noheader,nounits"]).stdout || "").trim().split(/\r?\n/)[0]) || 0;
function hardware() {
  const gpu = (sh("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader"]).stdout || "").trim().split(/\r?\n/)[0] || "unknown GPU";
  const cpu = (sh("powershell", ["-NoProfile", "-Command", "(Get-CimInstance Win32_Processor | Select-Object -First 1).Name"]).stdout || "").trim() || os.cpus()[0]?.model || "unknown CPU";
  const ram = `${Math.round(os.totalmem() / 1024 ** 3)} GB RAM`;
  const v = sh(exe("llama-server"), ["--version"]);
  const build = (`${v.stdout || ""}${v.stderr || ""}`.match(/version:\s*(\S+)/) || [])[1] || path.basename(LLAMA);
  return { gpu, cpu, ram, llamaCpp: build, text: `${cpu}, ${gpu}, ${ram}, llama.cpp ${build}` };
}
const hw = hardware();
const baseline = gpuUsedMiB();
if (baseline > 1500 && !opt.force) {
  console.error(`GPU already uses ${baseline} MiB (Jarvis voice or the llama router?). Stop them, or pass --force.`);
  process.exit(3);
}
log("hardware:", hw.text, `| GPU in use before: ${baseline} MiB`);

// ---- memory monitor ----
const memory = { vramPeakMiB: 0, ramPeakMiB: 0 };
const monitor = setInterval(() => {
  memory.vramPeakMiB = Math.max(memory.vramPeakMiB, gpuUsedMiB() - baseline);
  const csv = ["llama-bench.exe", "llama-server.exe"].map((img) => sh("tasklist", ["/FI", `IMAGENAME eq ${img}`, "/FO", "CSV", "/NH"]).stdout || "").join("\n");
  memory.ramPeakMiB = Math.max(memory.ramPeakMiB, tasklistMiB(csv));
}, 2000);

const result = {
  suite: SUITE_VERSION, date, model: String(opt.name), quant: String(opt.quant || ""), file: path.basename(String(opt.model)), where: "local",
  hardware: hw, settings: [...BENCH_EXTRA, "|", ...SERVER_EXTRA, ...(NO_THINK ? ["| no-think"] : [])].join(" ").trim(), speed: {}, memory, code: [], summary: null, tools: [], replies: {}, fits: true,
};

// ---- speed ----
function runBench(depth) {
  return new Promise((resolve) => {
    const a = ["-m", String(opt.model), "-fa", "1", "-t", "8", "-p", "512", "-n", "128", "-d", String(depth), "-r", "2", "-o", "json", ...BENCH_EXTRA];
    log("llama-bench", a.join(" "));
    const p = spawn(exe("llama-bench"), a, { cwd: LLAMA, windowsHide: true, env: llamaEnv() });
    let out = ""; let err = "";
    p.stdout.on("data", (d) => { out += d; });
    p.stderr.on("data", (d) => { err += d; });
    const kill = setTimeout(() => p.kill(), 30 * 60_000);
    p.on("close", (code) => {
      clearTimeout(kill);
      try { resolve({ ok: code === 0, rows: JSON.parse(out) }); } catch { resolve({ ok: false, error: (err.split(/\r?\n/).filter(Boolean).slice(-3).join(" | ") || `exit ${code}`).slice(0, 300) }); }
    });
  });
}

if (!opt["skip-speed"]) {
  for (const depth of DEPTHS) {
    const r = await runBench(depth);
    if (r.ok) Object.assign(result.speed, parseBench(r.rows));
    else {
      result.speed[String(depth)] = { depth, error: r.error };
      if (depth === 0) result.fits = false;
      log(`depth ${depth} failed:`, r.error);
    }
  }
  log("speed:", JSON.stringify(result.speed));
}

// ---- tasks ----
async function chat(base, body, headers = {}) {
  const res = await fetch(`${base}/chat/completions`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(10 * 60_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

// Model-written code runs in a Docker container without network when Docker is up (sandbox.mjs, 2026-12-12), else in
// the old Node --permission process; each result says which (`sandbox`).
function runCode(code, fn, cases) {
  return runModelCode(code, fn, cases);
}

async function runTasks(target) {
  const out = { code: [], summary: null, tools: [], replies: {}, finish: {}, tgServer: [] };
  const call = (body) => chat(target.base, { model: target.model, temperature: 0, seed: 1, max_tokens: TASK_MAX_TOKENS, ...target.extraBody, ...body }, target.headers);
  const finish = (key, j) => { out.finish[key] = j?.choices?.[0]?.finish_reason || null; };
  const content = (j) => stripThinking(j?.choices?.[0]?.message?.content || "");
  const timing = (j) => { const t = Number(j?.timings?.predicted_per_second); if (Number.isFinite(t) && t > 0) out.tgServer.push(Math.round(t * 10) / 10); };
  for (const t of CODE_TASKS) {
    try {
      const j = await call({ messages: [{ role: "system", content: CODE_SYSTEM }, { role: "user", content: t.prompt }] });
      timing(j); finish(`code:${t.id}`, j);
      const reply = content(j);
      out.replies[`code:${t.id}`] = reply;
      const r = runCode(extractCode(reply), t.id, t.cases);
      out.code.push({ id: t.id, passed: r.passed, total: r.total, errors: r.errors, sandbox: r.sandbox });
    } catch (e) { out.code.push({ id: t.id, passed: 0, total: t.cases.length, errors: [String(e.message || e)] }); }
    log(`code ${t.id}:`, `${out.code.at(-1).passed}/${out.code.at(-1).total}`);
  }
  try {
    const j = await call({ messages: [{ role: "user", content: SUMMARY_PROMPT }] });
    timing(j); finish("summary", j);
    out.replies.summary = content(j);
    out.summary = scoreSummary(out.replies.summary);
  } catch (e) { out.summary = { words: 0, kept: [], facts: 0, of: 5, withinLimit: false, pass: false, error: String(e.message || e) }; }
  log("summary:", `${out.summary.facts}/${out.summary.of}`, `${out.summary.words} words`);
  for (const tc of TOOL_CASES) {
    try {
      const j = await call({ tools: TOOLS, tool_choice: "auto", messages: [{ role: "user", content: tc.ask }] });
      timing(j); finish(`tool:${tc.id}`, j);
      const msg = j?.choices?.[0]?.message || {};
      out.replies[`tool:${tc.id}`] = { content: msg.content || "", tool_calls: msg.tool_calls || [] };
      out.tools.push(scoreToolCall(msg, tc));
    } catch (e) { out.tools.push({ id: tc.id, pass: false, reason: String(e.message || e).slice(0, 200) }); }
    log(`tool ${tc.id}:`, out.tools.at(-1).pass ? "pass" : out.tools.at(-1).reason);
  }
  return out;
}

async function waitHealthy(base, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const r = await fetch(base.replace(/\/v1$/, "/health"), { signal: AbortSignal.timeout(3000) }); if (r.ok) return true; } catch { /* still loading */ }
    await new Promise((r) => setTimeout(r, 2000));
  }
  return false;
}

if (!opt["skip-tasks"] && result.fits) {
  const a = ["-m", String(opt.model), "--host", "127.0.0.1", "--port", String(PORT), "-c", String(CTX), "--jinja", "-fa", "on", "-t", "6", "--no-webui", ...SERVER_EXTRA];
  log("llama-server", a.join(" "));
  const server = spawn(exe("llama-server"), a, { cwd: LLAMA, windowsHide: true, stdio: ["ignore", "ignore", "pipe"], env: llamaEnv() });
  let serverErr = "";
  server.stderr.on("data", (d) => { serverErr = (serverErr + d).slice(-4000); });
  const base = `http://127.0.0.1:${PORT}/v1`;
  try {
    if (!(await waitHealthy(base, 5 * 60_000))) throw new Error(`llama-server did not start: ${serverErr.split(/\r?\n/).filter(Boolean).slice(-2).join(" | ")}`);
    const t = await runTasks({ base, model: String(opt.name), extraBody: NO_THINK ? { chat_template_kwargs: { enable_thinking: false } } : {}, headers: {} });
    Object.assign(result, { code: t.code, summary: t.summary, tools: t.tools, replies: t.replies, finish: t.finish });
    if (t.tgServer.length) result.speed.server = { tg: t.tgServer.sort((x, y) => x - y)[Math.floor(t.tgServer.length / 2)], note: "median generation speed during the tasks, llama-server settings" };
  } catch (e) {
    result.tasksError = String(e.message || e);
    log("tasks failed:", result.tasksError);
  } finally {
    server.kill();
  }
}
clearInterval(monitor);
result.score = taskScore(result);

// ---- optional API reference ----
let ref = null;
// The key in .env.local wins over an inherited shell variable (2026-12-07: a stale Windows user variable answered
// 401 "User not found" while the .env.local key was valid; node --env-file never overrides a variable already set).
const openRouterKey = () => {
  const file = path.join(here, "..", "..", ".env.local");
  const line = existsSync(file) ? readFileSync(file, "utf8").split(/\r?\n/).find((l) => l.startsWith("OPENROUTER_API_KEY=")) : null;
  return (line ? line.slice("OPENROUTER_API_KEY=".length).trim().replace(/^["']|["']$/g, "") : "") || process.env.OPENROUTER_API_KEY || "";
};
if (opt.ref && typeof opt.ref === "string") {
  const key = openRouterKey();
  if (!key) log("--ref skipped: OPENROUTER_API_KEY not set (run with node --env-file=.env.local)");
  else {
    log("API reference:", opt.ref);
    const t = await runTasks({
      base: "https://openrouter.ai/api/v1", model: opt.ref, extraBody: { provider: { data_collection: "deny" } },
      headers: { authorization: `Bearer ${key}`, "x-title": "TeckyTalkAI bench" },
    });
    ref = { suite: SUITE_VERSION, date, model: opt.ref, quant: "", where: "api (OpenRouter)", code: t.code, summary: t.summary, tools: t.tools, replies: t.replies, speed: {}, memory: {}, fits: true, settings: "temperature 0" };
    ref.score = taskScore(ref);
  }
}

// ---- write ----
writeFileSync(path.join(runDir, "result.json"), JSON.stringify({ ...result, reference: ref }, null, 2));
const csvPath = path.join(OUT, "leaderboard.csv");
if (!existsSync(csvPath)) writeFileSync(csvPath, `${LEADERBOARD_COLUMNS.join(",")}\n`);
// --skip-speed --skip-tasks --ref = only the API reference: no empty local row.
if (!opt["skip-speed"] || !opt["skip-tasks"]) appendFileSync(csvPath, `${leaderboardRow(result)}\n`);
if (ref) appendFileSync(csvPath, `${leaderboardRow(ref)}\n`);
writeFileSync(path.join(OUT, "leaderboard.md"), leaderboardMarkdown(parseCsv(readFileSync(csvPath, "utf8")), hw.text));
log(`done: score ${result.score}${ref ? `, reference ${ref.model} ${ref.score}` : ""}. Files: ${runDir}, ${csvPath}`);
// Public leaderboard repository (github-repo.mjs): rebuilt after every run, pushed only once it has a remote.
if (existsSync(path.join(here, "github-repo.mjs"))) {
  const pub = spawnSync(process.execPath, [path.join(here, "github-repo.mjs"), "--out", OUT, "--push"], { encoding: "utf8" });
  log(String(pub.stdout || pub.stderr || "").trim().slice(0, 300));
}
