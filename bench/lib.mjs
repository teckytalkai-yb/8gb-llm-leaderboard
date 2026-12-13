// TeckyTalkAI "8 GB laptop" benchmark: pure helpers (owner 2026-12-07, strategy current.md > TeckyTalkAI).
// Every score is checked by code, never by an AI judge, so a viewer can rerun it and get the same verdict.
// Runner: scripts/tecky-bench/run.mjs. Test: npm run test:tecky-bench.

/** The fixed task suite, version it when a task changes (results of different versions are not compared). */
export const SUITE_VERSION = "2026-12-07.1";

export const CODE_TASKS = [
  {
    id: "slugify",
    prompt: "Write a JavaScript function named slugify(text) that lowercases the text, turns every run of characters that are not a-z or 0-9 into a single hyphen, and removes hyphens at the start and end. Example: slugify(\"Hello, World!\") returns \"hello-world\".",
    cases: [
      [["Hello, World!"], "hello-world"],
      [["  a--b  "], "a-b"],
      [["Qwen4 35B-A3B (UD)"], "qwen4-35b-a3b-ud"],
      [[""], ""],
      [["---"], ""],
    ],
  },
  {
    id: "parseDuration",
    prompt: "Write a JavaScript function named parseDuration(text) that turns a duration like \"1h30m\", \"45s\" or \"2m5s\" into a number of seconds. Units are h, m and s, each at most once, in that order. Return null for anything else (empty string, unknown unit, no number).",
    cases: [
      [["1h30m"], 5400],
      [["45s"], 45],
      [["2m5s"], 125],
      [["10h"], 36000],
      [["abc"], null],
      [[""], null],
      [["5x"], null],
    ],
  },
  {
    id: "mergeIntervals",
    prompt: "Write a JavaScript function named mergeIntervals(intervals) that takes an array of [start, end] pairs of numbers, possibly unsorted, and returns a new array where overlapping or touching intervals are merged, sorted by start. Example: [[1,3],[2,6],[8,10]] returns [[1,6],[8,10]].",
    cases: [
      [[[[1, 3], [2, 6], [8, 10], [15, 18]]], [[1, 6], [8, 10], [15, 18]]],
      [[[[1, 4], [4, 5]]], [[1, 5]]],
      [[[]], []],
      [[[[5, 6], [1, 2]]], [[1, 2], [5, 6]]],
      [[[[1, 10], [2, 3]]], [[1, 10]]],
    ],
  },
];

export const CODE_SYSTEM = "You are a careful JavaScript developer. Reply with exactly one ```js code block containing the function, no explanation, no tests, no imports or exports.";

/** Invented test passage (not a claim about the world): every fact the summary must keep is checkable by a pattern. */
export const SUMMARY_PASSAGE = [
  "The town council of Lake Arden met on Tuesday to approve the upgrade of the municipal water plant, which opened in 1962 and now serves 41,000 households across the valley.",
  "Engineers told the council that the pumps installed in the 1990s use far more electricity than modern units, and that two of the four filter beds need to be rebuilt because sand has leaked into the outflow pipes.",
  "The approved plan replaces all four pumps, rebuilds the filter beds, adds a small solar field on the roof of the storage building and installs remote sensors along the main pipeline.",
  "The total cost is 3.8 million euros. Half comes from a regional infrastructure fund, a quarter from a low-interest loan and the rest from the utility's own reserves; water bills will not rise this year.",
  "Work starts in April and is planned to finish in March 2028. During the works the plant keeps running at reduced capacity, and residents may notice lower pressure at night between 1 and 5 am.",
  "According to the engineers, the new pumps and the solar field together cut the plant's energy use by 22 percent, and the sensors should find leaks within hours instead of weeks.",
  "Two council members voted against the plan, arguing that the solar field should have been built on unused land near the old quarry instead of the storage roof.",
].join(" ");

export const SUMMARY_MAX_WORDS = 70;
export const SUMMARY_PROMPT = `Summarise the following text in at most ${SUMMARY_MAX_WORDS} words, in English, as plain prose. Keep the key numbers.\n\n${SUMMARY_PASSAGE}`;

/** The facts a good summary keeps. */
export const SUMMARY_FACTS = [
  { id: "place", re: /lake\s+arden/i },
  { id: "households", re: /41[,.\s]?000|41k|41 thousand/i },
  { id: "cost", re: /3[.,]8[\s-]*(million|mln|m\b)|€\s?3[.,]8/i },
  { id: "end", re: /(march\s+)?2028/i },
  { id: "energy", re: /22\s*(%|percent|per cent)/i },
];

export const TOOLS = [
  {
    type: "function",
    function: {
      name: "get_weather",
      description: "Current weather for a city.",
      parameters: {
        type: "object",
        properties: { city: { type: "string" }, unit: { type: "string", enum: ["celsius", "fahrenheit"] } },
        required: ["city", "unit"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_time",
      description: "Current local time in an IANA time zone, e.g. Europe/Rome.",
      parameters: { type: "object", properties: { timezone: { type: "string" } }, required: ["timezone"] },
    },
  },
];

export const TOOL_CASES = [
  { id: "weather", ask: "What's the weather in Turin right now? Use Celsius.", name: "get_weather", check: (a) => /turin|torino/i.test(String(a.city || "")) && a.unit === "celsius" },
  { id: "time", ask: "What time is it in Tokyo?", name: "get_time", check: (a) => /^asia\/tokyo$/i.test(String(a.timezone || "")) },
  { id: "no-tool", ask: "In one word: what colour is a clear daytime sky?", name: null, check: () => true },
];

/** First fenced code block (```js / ```javascript / ```), else the whole reply; `export` keywords removed. */
export function extractCode(reply) {
  const text = String(reply || "");
  const m = /```(?:js|javascript|ts|typescript)?[^\n]*\n([\s\S]*?)```/i.exec(text);
  const code = (m ? m[1] : text).trim();
  return code.replace(/^\s*export\s+default\s+/gm, "").replace(/^\s*export\s+/gm, "");
}

/** Reasoning models may wrap their thoughts in <think>...</think>: never score those. */
export const stripThinking = (text) => String(text || "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

export const wordCount = (text) => (String(text || "").trim().match(/\S+/g) || []).length;

export function scoreSummary(reply) {
  const text = stripThinking(reply);
  const words = wordCount(text);
  const kept = SUMMARY_FACTS.filter((f) => f.re.test(text)).map((f) => f.id);
  const withinLimit = words > 0 && words <= SUMMARY_MAX_WORDS;
  return { words, kept, facts: kept.length, of: SUMMARY_FACTS.length, withinLimit, pass: withinLimit && kept.length === SUMMARY_FACTS.length };
}

/** One OpenAI-style assistant message against a tool case. */
export function scoreToolCall(message, tc) {
  const calls = Array.isArray(message?.tool_calls) ? message.tool_calls : [];
  if (tc.name === null) return { id: tc.id, pass: calls.length === 0, reason: calls.length ? "called a tool when none was needed" : "answered directly" };
  if (calls.length !== 1) return { id: tc.id, pass: false, reason: calls.length ? `${calls.length} tool calls` : "no tool call" };
  const fn = calls[0]?.function || {};
  if (fn.name !== tc.name) return { id: tc.id, pass: false, reason: `called ${fn.name || "?"}` };
  let args;
  try { args = typeof fn.arguments === "string" ? JSON.parse(fn.arguments) : fn.arguments; } catch { return { id: tc.id, pass: false, reason: "arguments are not valid JSON" }; }
  if (!args || typeof args !== "object") return { id: tc.id, pass: false, reason: "no arguments" };
  return { id: tc.id, pass: Boolean(tc.check(args)), reason: tc.check(args) ? "ok" : `wrong arguments ${JSON.stringify(args)}` };
}

/** Deep equality for JSON values (test cases). */
export const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * llama-bench -o json rows -> { pp, tg } tokens/s per depth. pp = prompt processing (n_prompt > 0), tg = generation.
 */
export function parseBench(rows) {
  const out = {};
  for (const r of Array.isArray(rows) ? rows : []) {
    const depth = Number(r.n_depth || 0);
    const key = String(depth);
    out[key] ||= { depth };
    const ts = Math.round(Number(r.avg_ts) * 10) / 10;
    if (Number(r.n_prompt) > 0 && !Number(r.n_gen)) out[key].pp = ts;
    else if (Number(r.n_gen) > 0 && !Number(r.n_prompt)) out[key].tg = ts;
  }
  return out;
}

/** "1,234,567 K" (tasklist) -> MiB. */
export function tasklistMiB(csv) {
  let total = 0;
  for (const line of String(csv || "").split(/\r?\n/)) {
    const cols = line.match(/"([^"]*)"/g);
    if (!cols || cols.length < 5) continue;
    const kb = Number(cols[4].replace(/[^0-9]/g, ""));
    if (Number.isFinite(kb)) total += kb;
  }
  return Math.round(total / 1024);
}

/** Overall task score 0-100: code cases, summary facts (0 if over the word limit), tool cases, equal weight per family. */
export function taskScore(result) {
  const code = result.code?.length ? result.code.reduce((s, c) => s + c.passed / c.total, 0) / result.code.length : 0;
  const summary = result.summary ? (result.summary.withinLimit ? result.summary.facts / result.summary.of : 0) : 0;
  const tools = result.tools?.length ? result.tools.filter((t) => t.pass).length / result.tools.length : 0;
  return Math.round(((code + summary + tools) / 3) * 100);
}

export const LEADERBOARD_COLUMNS = ["date", "model", "quant", "where", "suite", "score", "code", "summary", "tools", "tg_0", "tg_4k", "tg_32k", "pp_4k", "tg_tasks", "vram_peak_mib", "ram_peak_mib", "fits", "settings"];

const csvCell = (v) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function leaderboardRow(r) {
  const tg = (d) => r.speed?.[d]?.tg ?? "";
  const codePassed = (r.code || []).reduce((s, c) => s + c.passed, 0);
  const codeTotal = (r.code || []).reduce((s, c) => s + c.total, 0);
  const row = {
    date: r.date, model: r.model, quant: r.quant || "", where: r.where || "local", suite: SUITE_VERSION, score: r.score,
    code: codeTotal ? `${codePassed}/${codeTotal}` : "", summary: r.summary ? `${r.summary.facts}/${r.summary.of}${r.summary.withinLimit ? "" : " (too long)"}` : "",
    tools: r.tools?.length ? `${r.tools.filter((t) => t.pass).length}/${r.tools.length}` : "",
    tg_0: tg("0"), tg_4k: tg("4096"), tg_32k: tg("32768"), pp_4k: r.speed?.["4096"]?.pp ?? "", tg_tasks: r.speed?.server?.tg ?? "",
    vram_peak_mib: r.memory?.vramPeakMiB ?? "", ram_peak_mib: r.memory?.ramPeakMiB ?? "", fits: r.fits === false ? "no" : "yes", settings: r.settings || "",
  };
  return LEADERBOARD_COLUMNS.map((c) => csvCell(row[c])).join(",");
}

/** CSV text -> rows (simple quoted CSV, as written by leaderboardRow). */
export function parseCsv(text) {
  const lines = String(text || "").split(/\r?\n/).filter(Boolean);
  const cells = (line) => {
    const out = []; let cur = ""; let q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true; else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch;
    }
    out.push(cur);
    return out;
  };
  if (!lines.length) return [];
  const head = cells(lines[0]);
  return lines.slice(1).map((l) => Object.fromEntries(cells(l).map((v, i) => [head[i], v])));
}

/** Markdown leaderboard: runs of the current suite (local and API reference), best score first, then generation speed at 4k. */
export function leaderboardMarkdown(rows, hardware) {
  const local = rows.filter((r) => r.suite === SUITE_VERSION);
  local.sort((a, b) => Number(b.score) - Number(a.score) || Number(b.tg_4k || 0) - Number(a.tg_4k || 0));
  const head = "| # | Model | Quant | Where | Score | Code | Summary | Tools | Gen tok/s (0 / 4k / 32k ctx) | Gen tok/s in tasks | VRAM peak | Settings | Date |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|";
  const body = local.map((r, i) => `| ${i + 1} | ${r.model} | ${r.quant} | ${r.where} | ${r.score} | ${r.code} | ${r.summary} | ${r.tools} | ${[r.tg_0, r.tg_4k, r.tg_32k].map((v) => v || "-").join(" / ")} | ${r.tg_tasks || "-"} | ${r.vram_peak_mib ? `${r.vram_peak_mib} MiB` : "-"} | ${r.settings ? "`" + r.settings.replace(/\|/g, "/") + "`" : "-"} | ${r.date} |`);
  return [`# 8 GB laptop leaderboard (suite ${SUITE_VERSION})`, "", hardware ? `Hardware: ${hardware}` : "", "", head, ...body, ""].join("\n");
}

/* ------------------------------------------------------------------ 8 GB verdict for news Shorts (2026-12-07) */
// YouTube team review 2026-12-07: the Qwen4 Short said "35B is a lot for a normal laptop" while this laptop had run
// that size class at ~30 tok/s. A news Short now opens on the 8 GB angle, but only from what is known: this model
// measured, a model of the same size measured (said as such), or plain arithmetic (too big to load at 4-bit).

export const LAPTOP = { vramGB: 8, ramGB: 32, gpu: "RTX 4060" };
export const DEFAULT_LEADERBOARD = "<out>/leaderboard.csv";
/** Generation speed (tok/s) from which a model counts as usable / borderline on the laptop. */
export const VERDICT_TG = { runs: 15, tight: 5 };
/** GB per billion parameters at a 4-bit GGUF (about 4.8 bits each, plus a little for the cache). */
const GB_PER_B_4BIT = 0.6;

/** "35B" / "1.1T" / "800M" -> billions. */
export function billions(v) {
  const m = /(\d+(?:\.\d+)?)\s*([BTM])\b/i.exec(String(v || ""));
  return m ? Number(m[1]) * { M: 0.001, B: 1, T: 1000 }[m[2].toUpperCase()] : null;
}

/** Model name -> { total, active } in billions ("Qwen4-35B-A3B" -> 35 / 3; "Llama 8B" -> 8 / null). */
export function paramsOfName(name) {
  const s = String(name || "");
  const active = /(?:^|[^A-Za-z0-9])A(\d+(?:\.\d+)?)B(?![A-Za-z])/i.exec(s);
  const total = /(?<![A-Za-z0-9.])(\d+(?:\.\d+)?)([BT])(?![A-Za-z])/i.exec(s.replace(/(?:^|[^A-Za-z0-9])A\d+(?:\.\d+)?B(?![A-Za-z])/gi, " "));
  return { total: total ? Number(total[1]) * (total[2].toUpperCase() === "T" ? 1000 : 1) : null, active: active ? Number(active[1]) : null };
}

const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const speedOf = (r) => Number(r.tg_tasks) || Number(r.tg_4k) || Number(r.tg_0) || null;
const near = (a, b, tol) => a && b && Math.abs(a - b) / b <= tol;

/**
 * What the laptop can say about a model: { verdict: RUNS | TIGHT | NO | UNTESTED, basis: same | class | math | none,
 * model, quant, tg, needGB }. `rows` = parsed leaderboard.csv (local rows only count); `model` = the release's name;
 * total/active in billions (from the facts, else from the name).
 */
export function eightGbVerdict(rows, { model, total = null, active = null }) {
  const own = paramsOfName(model);
  const t = total ?? own.total;
  const a = active ?? own.active;
  const local = (rows || []).filter((r) => (r.where || "local") === "local" && r.model);
  const judge = (r, basis) => {
    const tg = speedOf(r);
    const verdict = r.fits === "no" ? "NO" : !tg ? "UNTESTED" : tg >= VERDICT_TG.runs ? "RUNS" : tg >= VERDICT_TG.tight ? "TIGHT" : "NO";
    return { verdict, basis, model: r.model, quant: r.quant || null, tg: tg ? Math.round(tg) : null, needGB: null };
  };
  const key = norm(String(model || "").replace(/^[^:]{2,30}:\s*/, "").split(/\s+by\s+/)[0]);
  const best = (list) => list.sort((x, y) => (speedOf(y) || 0) - (speedOf(x) || 0))[0];
  const same = key.length >= 4 ? best(local.filter((r) => norm(r.model).includes(key))) : null;
  if (same) return judge(same, "same");
  if (t) {
    const cls = local.filter((r) => {
      const p = paramsOfName(r.model);
      return near(p.total, t, 0.2) && (a ? p.active && p.active / a >= 0.5 && p.active / a <= 2 : !p.active);
    }).sort((x, y) => Math.abs(paramsOfName(x.model).total - t) - Math.abs(paramsOfName(y.model).total - t));
    if (cls.length) return judge(cls[0], "class");
    const needGB = Math.round(t * GB_PER_B_4BIT);
    if (needGB > LAPTOP.ramGB + LAPTOP.vramGB - 6) return { verdict: "NO", basis: "math", model: null, quant: null, tg: null, needGB };
  }
  return { verdict: "UNTESTED", basis: "none", model: null, quant: null, tg: null, needGB: null };
}

/** The verdict as a fact line for the news Short (its numbers become allowed in the narration), or null. */
export function laptopPoint(v) {
  const rig = `my ${LAPTOP.vramGB} GB ${LAPTOP.gpu} laptop`;
  if (v.basis === "same" && v.tg) return `Laptop test: it ran at ${v.tg} tok/s on ${rig} (llama.cpp${v.quant ? `, ${v.quant}` : ""})`;
  if (v.basis === "same" && v.verdict === "NO") return `Laptop test: it did not fit on ${rig}`;
  if (v.basis === "class" && v.tg) return `Laptop test: ${v.model}, a model of the same size, ran at ${v.tg} tok/s on ${rig} (llama.cpp); this exact model is not tested yet`;
  if (v.basis === "math") return `Laptop fit: about ${v.needGB} GB even at 4-bit, more than ${rig} with ${LAPTOP.ramGB} GB of RAM can load`;
  return null;
}

/** Cover badge: { label, sub, tone } (tone: good | warn | bad | open). Never claims more than the basis. */
export function verdictBadge(v) {
  const tone = { RUNS: "good", TIGHT: "warn", NO: "bad", UNTESTED: "open" }[v.verdict] || "open";
  if (v.basis === "math") return { label: "TOO BIG FOR 8 GB", sub: `needs ~${v.needGB} GB at 4-bit`, tone };
  if (v.basis === "same") return { label: { RUNS: "RUNS ON 8 GB", TIGHT: "TIGHT ON 8 GB", NO: "TOO SLOW FOR 8 GB" }[v.verdict] || "8 GB: NOT TESTED YET", sub: v.tg ? `${v.tg} tok/s, measured` : null, tone };
  if (v.basis === "class") return { label: { RUNS: "LIKELY RUNS ON 8 GB", TIGHT: "LIKELY TIGHT ON 8 GB", NO: "LIKELY TOO SLOW" }[v.verdict] || "8 GB: NOT TESTED YET", sub: v.tg ? `same size ran ${v.tg} tok/s` : null, tone };
  return { label: "8 GB: NOT TESTED YET", sub: null, tone: "open" };
}
