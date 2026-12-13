// Where model-written code runs (2026-12-12, before showing code tests in videos). run-code.mjs keeps its vm context,
// but Node's --permission blocks files and processes, NOT the network: an escape from the vm could reach fetch.
// So the code runs in a throwaway Docker container when Docker is up: no network, read-only disk, 256 MB, 1 CPU,
// 64 processes, no capabilities, non-root. Only the local node:24 image is used (never pulled: downloads need the
// owner's OK). Without Docker it falls back to the old Node --permission process, with fetch/WebSocket removed first,
// and the result says which one ran (`sandbox`), so a video can show only Docker-run code tests.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RUNNER = path.join(path.dirname(fileURLToPath(import.meta.url)), "run-code.mjs");
export const SANDBOX_IMAGE = "node:24";

/** Pure: the docker run arguments (tested). */
export function dockerArgs(source, image = SANDBOX_IMAGE) {
  return [
    "run", "--rm", "-i", "--network", "none", "--read-only", "--memory", "256m", "--memory-swap", "256m", "--cpus", "1",
    "--pids-limit", "64", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--user", "node",
    image, "node", "--input-type=module", "-e", source,
  ];
}

let dockerState = null;
/** true when the Docker daemon answers and the node image is already on this PC. TECKY_CODE_SANDBOX=node forces Node. */
export function dockerSandboxReady(env = process.env) {
  if (env.TECKY_CODE_SANDBOX === "node") return false;
  if (dockerState === null) {
    const r = spawnSync("docker", ["image", "inspect", SANDBOX_IMAGE, "--format", "{{.Id}}"], { encoding: "utf8", windowsHide: true, timeout: 15_000 });
    dockerState = r.status === 0;
  }
  return dockerState;
}

/**
 * Runs one model-written function against its cases. Returns { passed, total, errors, sandbox: "docker" | "node" }.
 * `require` "docker" refuses to fall back (for code tests shown on video).
 */
export function runModelCode(code, fn, cases, { require: need = null, env = process.env } = {}) {
  const input = JSON.stringify({ code, fn, cases });
  const fail = (sandbox, msg) => ({ passed: 0, total: cases.length, errors: [`runner: ${String(msg || "no output").slice(0, 200)}`], sandbox });
  if (dockerSandboxReady(env)) {
    const r = spawnSync("docker", dockerArgs(readFileSync(RUNNER, "utf8")), { input, encoding: "utf8", timeout: 60_000, windowsHide: true });
    try { return { ...JSON.parse(r.stdout), sandbox: "docker" }; } catch { return fail("docker", r.stderr || r.error?.message); }
  }
  if (need === "docker") return fail("none", "Docker sandbox required (Docker Desktop off, or node:24 image missing)");
  const r = spawnSync(process.execPath, ["--permission", `--allow-fs-read=${RUNNER}`, RUNNER], { input, encoding: "utf8", timeout: 20_000, windowsHide: true });
  try { return { ...JSON.parse(r.stdout), sandbox: "node" }; } catch { return fail("node", r.stderr || r.error?.message); }
}
