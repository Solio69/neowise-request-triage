import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

let serverProcess;
let baseUrl;
let serverOutput = "";

async function findAvailablePort() {
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise((resolve, reject) => {
    listener.close((error) => (error ? reject(error) : resolve()));
  });
  return port;
}

before(async () => {
  const port = await findAvailablePort();
  baseUrl = `http://127.0.0.1:${port}`;
  serverProcess = spawn(process.execPath, ["server.mjs"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: { ...process.env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  serverProcess.stdout.on("data", (chunk) => { serverOutput += chunk; });
  serverProcess.stderr.on("data", (chunk) => { serverOutput += chunk; });

  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (serverProcess.exitCode !== null) {
      throw new Error(`Server exited during startup: ${serverOutput}`);
    }
    try {
      const response = await fetch(baseUrl, { signal: AbortSignal.timeout(100) });
      if (response.ok) return;
    } catch {
      await delay(20);
    }
  }
  throw new Error(`Server did not start: ${serverOutput}`);
});

after(async () => {
  if (!serverProcess || serverProcess.exitCode !== null) return;
  serverProcess.kill();
  await once(serverProcess, "exit");
});

async function triage(body) {
  const response = await fetch(`${baseUrl}/api/triage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
  return { status: response.status, payload: await response.json() };
}

test("rejects malformed, missing, non-string and blank input", async () => {
  for (const body of ["{", "{}", "null", "[]", '{"text":2}', '{"text":""}', '{"text":"   "}']) {
    const result = await triage(body);
    assert.deepEqual(result, { status: 400, payload: { status: "invalid_input" } }, body);
  }
});

test("returns a validated topic and draft for a normal request", async () => {
  const result = await triage(JSON.stringify({ text: "Когда будет доставка?" }));
  assert.deepEqual(result, {
    status: 200,
    payload: {
      status: "ready",
      topic: "delivery",
      draft: "Спасибо за обращение. Уточним детали заявки.",
    },
  });
});

test("sends model failures to manual review", async () => {
  for (const marker of ["[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
    const result = await triage(JSON.stringify({ text: marker }));
    assert.deepEqual(result, {
      status: 200,
      payload: { status: "manual_review", topic: null, draft: null },
    }, marker);
  }
});

test("stops waiting for the model after its deadline", async () => {
  const startedAt = performance.now();
  const result = await triage(JSON.stringify({ text: "[timeout]" }));
  const elapsed = performance.now() - startedAt;
  assert.deepEqual(result, {
    status: 200,
    payload: { status: "manual_review", topic: null, draft: null },
  });
  assert.ok(elapsed < 700, `The request took ${elapsed.toFixed(0)} ms`);
});
