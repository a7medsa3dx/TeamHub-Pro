import test from "node:test";
import assert from "node:assert/strict";
import { readLimitedRequestBody } from "../platform/read-limited-request-body.mjs";

function streamFrom(chunks, onCancel = () => {}) {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
      controller.close();
    },
    cancel(reason) {
      onCancel(reason);
    },
  });
}

test("reads a request body within the byte limit and decodes split UTF-8 safely", async () => {
  const body = await readLimitedRequestBody({ body: streamFrom(["\u0645", "\u0631\u062d\u0628\u0627"]) }, 10);
  assert.equal(body, "\u0645\u0631\u062d\u0628\u0627");
});

test("accepts a body exactly at the configured byte limit", async () => {
  const body = await readLimitedRequestBody({ body: streamFrom(["1234"]) }, 4);
  assert.equal(body, "1234");
});

test("cancels and rejects a body as soon as it exceeds the byte limit", async () => {
  let cancelled = false;
  const body = await readLimitedRequestBody({
    body: streamFrom(["1234", "5"], () => { cancelled = true; }),
  }, 4);
  assert.equal(body, null);
  assert.equal(cancelled, true);
});

test("returns an empty string when the request has no body", async () => {
  assert.equal(await readLimitedRequestBody({ body: null }, 0), "");
});

test("rejects invalid byte limits", async () => {
  await assert.rejects(() => readLimitedRequestBody({ body: null }, -1), TypeError);
  await assert.rejects(() => readLimitedRequestBody({ body: null }, 1.5), TypeError);
});
