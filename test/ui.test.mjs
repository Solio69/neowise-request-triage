import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
assert.ok(script, "The page must contain its client script");

function renderPage(fetchReply) {
  const message = { value: "" };
  const result = { textContent: "" };
  let submit;
  const form = {
    addEventListener(event, handler) {
      assert.equal(event, "submit");
      submit = handler;
    },
  };
  const elements = new Map([
    ["form", form],
    ["#message", message],
    ["#result", result],
  ]);
  runInNewContext(script, {
    document: { querySelector: (selector) => elements.get(selector) },
    fetch: fetchReply,
  });
  return {
    message,
    result,
    submit: () => submit({ preventDefault() {} }),
  };
}

function reply(payload) {
  return { json: async () => payload };
}

test("shows a useful manual-review message and clears an earlier draft", async () => {
  const responses = [
    { status: "ready", topic: "delivery", draft: "Первый черновик" },
    { status: "manual_review", topic: null, draft: null },
  ];
  const page = renderPage(async () => reply(responses.shift()));
  page.message.value = "Доставка";
  await page.submit();
  assert.match(page.result.textContent, /Тема: Доставка/);
  assert.match(page.result.textContent, /Первый черновик/);

  page.message.value = "[bad-topic]";
  await page.submit();
  assert.match(page.result.textContent, /вручную/i);
  assert.doesNotMatch(page.result.textContent, /Первый черновик/);
});

test("keeps the newest result when replies arrive in reverse order", async () => {
  const resolvers = [];
  const page = renderPage(() => new Promise((resolve) => resolvers.push(resolve)));

  page.message.value = "Первый запрос";
  const first = page.submit();
  page.message.value = "Второй запрос";
  const second = page.submit();

  resolvers[1](reply({ status: "ready", topic: "other", draft: "Новый черновик" }));
  await second;
  resolvers[0](reply({ status: "ready", topic: "other", draft: "Старый черновик" }));
  await first;

  assert.match(page.result.textContent, /Новый черновик/);
  assert.doesNotMatch(page.result.textContent, /Старый черновик/);
});

test("explains invalid input and network errors without showing a draft", async () => {
  const invalidPage = renderPage(async () => reply({ status: "invalid_input" }));
  invalidPage.message.value = "  ";
  await invalidPage.submit();
  assert.match(invalidPage.result.textContent, /Введите текст заявки/);

  const offlinePage = renderPage(async () => { throw new Error("offline"); });
  offlinePage.message.value = "Заявка";
  await offlinePage.submit();
  assert.match(offlinePage.result.textContent, /вручную/i);
  assert.doesNotMatch(offlinePage.result.textContent, /черновик ответа:/i);
});
