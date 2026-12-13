// Runs one model-written function against its test cases, isolated: a fresh vm context with no require, process, fs
// or network, 2 s for the code and 1 s per case. Started by run.mjs as a separate Node process (with --permission,
// so even an escape cannot write files or spawn), input on stdin: {code, fn, cases}. Prints {passed, total, errors}.
import vm from "node:vm";

// 2026-12-12: network globals removed before any model code runs (the vm can be escaped; --permission does not stop
// the network). The real wall is the Docker container without network (sandbox.mjs); this is the fallback's floor.
for (const k of ["fetch", "WebSocket", "EventSource", "XMLHttpRequest", "Request", "Response", "Headers"]) {
  try { delete globalThis[k]; } catch { /* not deletable */ }
}

let raw = "";
process.stdin.setEncoding("utf8");
for await (const chunk of process.stdin) raw += chunk;
const { code, fn, cases } = JSON.parse(raw);

const out = { passed: 0, total: cases.length, errors: [] };
const ctx = vm.createContext({});
try {
  vm.runInContext(String(code), ctx, { timeout: 2000 });
} catch (e) {
  out.errors.push(`load: ${String(e?.message || e).slice(0, 200)}`);
  process.stdout.write(JSON.stringify(out));
  process.exit(0);
}
if (!/^[A-Za-z_$][\w$]*$/.test(fn) || vm.runInContext(`typeof ${fn}`, ctx) !== "function") {
  out.errors.push(`no function named ${fn}`);
  process.stdout.write(JSON.stringify(out));
  process.exit(0);
}
for (const [args, expected] of cases) {
  try {
    const got = vm.runInContext(`JSON.stringify(${fn}(...${JSON.stringify(args)}))`, ctx, { timeout: 1000 });
    const want = JSON.stringify(expected);
    if ((got === undefined ? "undefined" : got) === want) out.passed++;
    else out.errors.push(`${JSON.stringify(args)} -> ${got} (want ${want})`.slice(0, 200));
  } catch (e) {
    out.errors.push(`${JSON.stringify(args)} threw ${String(e?.message || e).slice(0, 120)}`);
  }
}
process.stdout.write(JSON.stringify(out));
