import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { triageText } from "./triage.mjs";

const html = await readFile(new URL("./index.html", import.meta.url));
const INVALID_INPUT_RESULT = Object.freeze({ status: "invalid_input" });

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

async function readRequestBody(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

function parseRequestText(rawBody) {
  try {
    const body = JSON.parse(rawBody);
    return typeof body?.text === "string" && body.text.trim() ? body.text : null;
  } catch {
    return null;
  }
}

async function handleTriageRequest(request, response) {
  const text = parseRequestText(await readRequestBody(request));
  if (text === null) return sendJson(response, 400, INVALID_INPUT_RESULT);

  return sendJson(response, 200, await triageText(text));
}

createServer(async (request, response) => {
  if (request.method === "GET" && request.url === "/") {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(html);
    return;
  }
  if (request.method !== "POST" || request.url !== "/api/triage") {
    return sendJson(response, 404, { status: "not_found" });
  }
  try {
    await handleTriageRequest(request, response);
  } catch {
    sendJson(response, 500, { status: "server_error" });
  }
}).listen(Number(process.env.PORT || 3000), "127.0.0.1");
