import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { BudgetExhaustedError, GithubClient, GithubError, type GithubClientOptions } from "./github.js";

const TOKEN = "ghp_SECRETSECRETSECRETSECRETSECRET123456";

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

interface Call {
  url: string;
  headers: Headers;
}

/** A client on a fake clock: `sleep` moves the clock instead of waiting. */
function setup(
  handler: (url: URL, call: Call, n: number) => Response | Promise<Response>,
  over: Partial<GithubClientOptions> = {},
) {
  const calls: Call[] = [];
  const sleeps: number[] = [];
  let clock = 1_000_000_000_000;
  const client = new GithubClient({
    token: TOKEN,
    fetch: async (input, init) => {
      const call = { url: String(input), headers: new Headers(init?.headers) };
      calls.push(call);
      return handler(new URL(call.url), call, calls.length);
    },
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    ...over,
  });
  return { client, calls, sleeps, clock: () => clock };
}

describe("GithubClient requests", () => {
  test("token goes in the Authorization header only; generic User-Agent; only api.github.com", async () => {
    const { client, calls } = setup(() => json({ ok: true }));
    await client.get("/repos/anthropics/skills?x=1");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api.github.com/repos/anthropics/skills?x=1");
    assert.equal(calls[0].headers.get("authorization"), `Bearer ${TOKEN}`);
    assert.equal(calls[0].headers.get("user-agent"), "idea-radar-skillhub");
    assert.ok(!calls[0].url.includes(TOKEN));
  });

  for (const path of ["https://evil.example/x", "//evil.example/x", "http://api.github.com/x", "repos/a/b", ""]) {
    test(`a path that is not an api.github.com path is refused without a request: ${JSON.stringify(path)}`, async () => {
      const { client, calls } = setup(() => json({}));
      await assert.rejects(client.get(path), /refus/i);
      assert.equal(calls.length, 0);
    });
  }

  test("a redirect inside api.github.com is followed; one to another host is refused and the token is not sent", async () => {
    const same = setup((url) =>
      url.pathname === "/repos/old/name"
        ? new Response(null, { status: 301, headers: { location: "https://api.github.com/repositories/42" } })
        : json({ id: 42 }),
    );
    assert.deepEqual(await same.client.get("/repos/old/name"), { id: 42 });
    assert.equal(same.calls.length, 2);

    const foreign = setup(
      () => new Response(null, { status: 302, headers: { location: "https://evil.example/steal" } }),
    );
    await assert.rejects(foreign.client.get("/repos/a/b"), /refus/i);
    assert.equal(foreign.calls.length, 1);
    assert.ok(foreign.calls.every((c) => c.url.startsWith("https://api.github.com/")));
  });

  test("an error never carries the token, even when fetch throws it", async () => {
    const { client } = setup(() => {
      throw new Error(`connect failed, header was Bearer ${TOKEN}`);
    });
    await assert.rejects(client.get("/repos/a/b"), (err: Error) => {
      assert.ok(!err.message.includes(TOKEN) && !String(err.stack).includes(TOKEN));
      assert.match(err.message, /\[redacted\]/);
      return true;
    });
  });

  test("a 404 is a GithubError with the status; the body text is not copied into the message", async () => {
    const { client } = setup(() => json({ message: `Not Found ${TOKEN}` }, 404));
    await assert.rejects(client.get("/repos/a/b"), (err: unknown) => {
      assert.ok(err instanceof GithubError);
      assert.equal(err.status, 404);
      assert.ok(!err.message.includes(TOKEN));
      return true;
    });
  });

  test("a 403 that is not a rate limit is not retried", async () => {
    const { client, calls, sleeps } = setup(() => json({ message: "Repository access blocked" }, 403));
    await assert.rejects(client.get("/repos/a/b"), (err: unknown) => err instanceof GithubError && err.status === 403);
    assert.equal(calls.length, 1);
    assert.deepEqual(sleeps, []);
  });
});

describe("GithubClient rate limits", () => {
  test("403 secondary limit with retry-after: waits that long, retries, succeeds", async () => {
    const { client, calls, sleeps } = setup((_u, _c, n) =>
      n === 1
        ? json({ message: "You have exceeded a secondary rate limit." }, 403, { "retry-after": "7" })
        : json({ ok: 1 }),
    );
    assert.deepEqual(await client.get("/repos/a/b"), { ok: 1 });
    assert.equal(calls.length, 2);
    assert.deepEqual(sleeps, [7000]);
  });

  test("403 secondary limit without retry-after: backs off at least a minute, and longer each time", async () => {
    const { client, sleeps } = setup((_u, _c, n) =>
      n <= 2 ? json({ message: "You have exceeded a secondary rate limit." }, 403) : json({ ok: 1 }),
    );
    assert.deepEqual(await client.get("/repos/a/b"), { ok: 1 });
    assert.equal(sleeps.length, 2);
    assert.ok(sleeps[0] >= 60_000 && sleeps[1] > sleeps[0], `sleeps ${sleeps}`);
  });

  test("429 with retry-after is waited out too", async () => {
    const { client, sleeps } = setup((_u, _c, n) =>
      n === 1 ? json({}, 429, { "retry-after": "3" }) : json({ ok: 1 }),
    );
    await client.get("/repos/a/b");
    assert.deepEqual(sleeps, [3000]);
  });

  test("a limit that never lifts stops after 3 retries with a BudgetExhaustedError", async () => {
    const { client, calls } = setup(() => json({}, 429, { "retry-after": "1" }));
    await assert.rejects(client.get("/repos/a/b"), BudgetExhaustedError);
    assert.equal(calls.length, 4);
  });

  test("hourly budget used up (remaining 0, reset far away): stops at once, no hour-long sleep", async () => {
    const reset = String(Math.floor(1_000_000_000_000 / 1000) + 3000);
    const { client, sleeps } = setup(() =>
      json({ message: "API rate limit exceeded" }, 403, { "x-ratelimit-remaining": "0", "x-ratelimit-reset": reset }),
    );
    await assert.rejects(client.get("/repos/a/b"), BudgetExhaustedError);
    assert.deepEqual(sleeps, []);
  });

  test("a reset a few seconds away is waited for", async () => {
    const reset = String(Math.floor(1_000_000_000_000 / 1000) + 5);
    const { client, sleeps } = setup((_u, _c, n) =>
      n === 1
        ? json({ message: "API rate limit exceeded" }, 403, {
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": reset,
          })
        : json({ ok: 1 }),
    );
    await client.get("/repos/a/b");
    assert.equal(sleeps.length, 1);
    assert.ok(sleeps[0] >= 5000 && sleeps[0] <= 7000, `slept ${sleeps[0]}`);
  });

  test("when remaining drops to the reserve, the next request is refused and never sent", async () => {
    const { client, calls } = setup(
      () => json({ ok: 1 }, 200, { "x-ratelimit-remaining": "100", "x-ratelimit-reset": "9999999999" }),
      {
        reserve: 100,
      },
    );
    await client.get("/repos/a/b");
    await assert.rejects(client.get("/repos/a/c"), BudgetExhaustedError);
    assert.equal(calls.length, 1);
    // the stop is sticky: every later request fails the same way
    await assert.rejects(client.get("/repos/a/d"), BudgetExhaustedError);
    assert.equal(calls.length, 1);
  });

  test("a remaining header with no reset header still arms the reserve stop", async () => {
    const { client, calls } = setup(() => json({ ok: 1 }, 200, { "x-ratelimit-remaining": "100" }), { reserve: 100 });
    await client.get("/repos/a/b");
    await assert.rejects(client.get("/repos/a/c"), BudgetExhaustedError);
    assert.equal(calls.length, 1);
  });

  test("remaining above the reserve keeps going", async () => {
    const { client, calls } = setup(
      () => json({ ok: 1 }, 200, { "x-ratelimit-remaining": "101", "x-ratelimit-reset": "9999999999" }),
      {
        reserve: 100,
      },
    );
    await client.get("/repos/a/b");
    await client.get("/repos/a/c");
    assert.equal(calls.length, 2);
  });

  test("at most 10 requests are in flight", async () => {
    let inFlight = 0;
    let max = 0;
    const { client } = setup(async () => {
      inFlight += 1;
      max = Math.max(max, inFlight);
      await new Promise((r) => setImmediate(r));
      inFlight -= 1;
      return json({ ok: 1 });
    });
    await Promise.all(Array.from({ length: 40 }, (_, i) => client.get(`/repos/a/r${i}`)));
    assert.equal(max, 10);
  });

  test("at most 30 Search calls in any minute: the 31st waits for the window", async () => {
    const { client, calls, sleeps, clock } = setup(() => json({ items: [] }));
    const start = clock();
    for (let i = 0; i < 30; i++) await client.get(`/search/repositories?q=topic:t${i}`);
    assert.deepEqual(sleeps, []);
    await client.get("/search/repositories?q=topic:t30");
    assert.equal(calls.length, 31);
    assert.ok(sleeps.length >= 1);
    assert.ok(clock() - start >= 60_000, `waited ${clock() - start} ms`);
  });

  test("non-Search calls do not count against the Search limit", async () => {
    const { client, sleeps } = setup(() => json({}));
    for (let i = 0; i < 60; i++) await client.get(`/repos/a/r${i}`);
    assert.deepEqual(sleeps, []);
  });
});
