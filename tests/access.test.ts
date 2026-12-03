// Issue 152: paid provider routes need a curator session or a rate limit.
// Issue 153: voice cloning stays off on the server by default.
import assert from "node:assert/strict";
import test from "node:test";
import { POST as research } from "@/app/api/research/route";
import { POST as transcribe } from "@/app/api/voice-memory/transcribe/route";
import { voiceCloneAllowed } from "@/app/api/voice-memory/shared";
import {
  CURATOR_COOKIE,
  curatorAccess,
  curatorToken,
} from "@/integrations/curator";
import {
  limitGroup,
  type RateLimiter,
  rateLimit,
} from "@/integrations/rate-limit/edge";

const req = (cookie = "") =>
  new Request("https://example.test/api/x", {
    method: "POST",
    headers: cookie ? { cookie } : {},
  });

test("curator: no password is open in dev and off in production", async () => {
  assert.equal(await curatorAccess(req(), { NODE_ENV: "development" }), "open");
  assert.equal(await curatorAccess(req(), { NODE_ENV: "production" }), "off");
});

test("curator: with a password only the right cookie opens", async () => {
  const env = { NODE_ENV: "production", CURATOR_PASSWORD: "s3cret" };
  assert.equal(await curatorAccess(req(), env), "locked");
  const wrong = `${CURATOR_COOKIE}=${await curatorToken("nope")}`;
  assert.equal(await curatorAccess(req(wrong), env), "locked");
  const right = `${CURATOR_COOKIE}=${await curatorToken("s3cret")}`;
  assert.equal(await curatorAccess(req(`a=1; ${right}`), env), "open");
  // The development default never overrides a set password.
  assert.equal(
    await curatorAccess(req(), { ...env, NODE_ENV: "development" }),
    "locked",
  );
});

test("curator routes refuse without a session and call no provider", async () => {
  const before = process.env.CURATOR_PASSWORD;
  process.env.CURATOR_PASSWORD = "s3cret";
  try {
    const r = await research(
      new Request("https://example.test/api/research", {
        method: "POST",
        body: JSON.stringify({ title: "Attus", allowAi: true }),
      }),
    );
    assert.equal(r.status, 401);
    assert.equal(((await r.json()) as { mode: string }).mode, "unavailable");
    const form = new FormData();
    form.set("audio", new Blob([new Uint8Array(10)]));
    const t = await transcribe(
      new Request("https://example.test/api/voice-memory/transcribe", {
        method: "POST",
        body: form,
      }),
    );
    assert.equal(t.status, 401);
  } finally {
    if (before === undefined) delete process.env.CURATOR_PASSWORD;
    else process.env.CURATOR_PASSWORD = before;
  }
});

test("rate limit: groups cover the paid and password routes only", () => {
  assert.equal(limitGroup("POST", "/api/ask"), "ask");
  assert.equal(limitGroup("POST", "/api/ask/listen"), "listen");
  assert.equal(limitGroup("POST", "/api/ingest"), "curator");
  assert.equal(limitGroup("POST", "/api/research"), "curator");
  assert.equal(limitGroup("POST", "/api/voice-memory/translate"), "curator");
  assert.equal(limitGroup("POST", "/api/curator/unlock"), "unlock");
  assert.equal(limitGroup("POST", "/api/museum-assets/unlock"), "unlock");
  assert.equal(limitGroup("GET", "/api/ask"), null);
  assert.equal(limitGroup("GET", "/"), null);
});

/** A fake binding: `limit` calls per key, like `simple.limit`. */
function fakeLimiter(limit: number): RateLimiter & { keys: string[] } {
  const counts = new Map<string, number>();
  const keys: string[] = [];
  return {
    keys,
    async limit({ key }) {
      keys.push(key);
      const n = counts.get(key) ?? 0;
      if (n >= limit) return { success: false };
      counts.set(key, n + 1);
      return { success: true };
    },
  };
}

const ask = (ip: string) =>
  new Request("https://example.test/api/ask", {
    method: "POST",
    headers: { "cf-connecting-ip": ip },
  });

test("rate limit: per IP, then 429; another IP still passes", async () => {
  const env = { RATE_LIMIT_CLIENT: fakeLimiter(2) };
  assert.equal(await rateLimit(ask("1.1.1.1"), env), null);
  assert.equal(await rateLimit(ask("1.1.1.1"), env), null);
  const over = await rateLimit(ask("1.1.1.1"), env);
  assert.equal(over?.status, 429);
  assert.equal(over?.headers.get("retry-after"), "60");
  assert.equal(await rateLimit(ask("2.2.2.2"), env), null);
  assert.deepEqual(env.RATE_LIMIT_CLIENT.keys.slice(0, 1), ["ask:1.1.1.1"]);
});

test("rate limit: the total cap stops many IPs together", async () => {
  const env = {
    RATE_LIMIT_CLIENT: fakeLimiter(100),
    RATE_LIMIT_ALL: fakeLimiter(3),
  };
  for (const ip of ["a", "b", "c"])
    assert.equal(await rateLimit(ask(ip), env), null);
  assert.equal((await rateLimit(ask("d"), env))?.status, 429);
});

test("rate limit: no binding or a faulty binding lets requests through", async () => {
  assert.equal(await rateLimit(ask("x"), {}), null);
  const broken: RateLimiter = {
    limit: () => Promise.reject(new Error("down")),
  };
  assert.equal(await rateLimit(ask("x"), { RATE_LIMIT_CLIENT: broken }), null);
  // Not a limited route: the binding is not called.
  const fake = fakeLimiter(0);
  const get = new Request("https://example.test/", { method: "GET" });
  assert.equal(await rateLimit(get, { RATE_LIMIT_CLIENT: fake }), null);
  assert.equal(fake.keys.length, 0);
});

test("voice clone: off unless ALLOW_VOICE_CLONE is exactly true", () => {
  assert.equal(voiceCloneAllowed({}), false);
  assert.equal(voiceCloneAllowed({ ALLOW_VOICE_CLONE: "1" }), false);
  assert.equal(voiceCloneAllowed({ ALLOW_VOICE_CLONE: "true" }), true);
});

test("live features: production default is the owl's AI summary only", async () => {
  const { liveFeatures, LIVE_FEATURES } = await import(
    "@/integrations/features"
  );
  assert.deepEqual([...liveFeatures({ NODE_ENV: "production" })], ["ask"]);
  assert.equal(
    liveFeatures({ NODE_ENV: "development" }).size,
    LIVE_FEATURES.length,
  );
  assert.deepEqual(
    [...liveFeatures({ NODE_ENV: "production", LIVE_FEATURES: "none" })],
    [],
  );
  assert.equal(
    liveFeatures({ NODE_ENV: "production", LIVE_FEATURES: "all" }).size,
    LIVE_FEATURES.length,
  );
  assert.deepEqual(
    [
      ...liveFeatures({
        NODE_ENV: "development",
        LIVE_FEATURES: " ask-voice, ASK ,bogus",
      }),
    ],
    ["ask", "ask-voice"],
  );
});

test("live features: an off feature calls no provider", async () => {
  const { GET: listen } = await import("@/app/api/ask/listen/route");
  const { GET: memory } = await import("@/app/api/voice-memory/route");
  const saved = { ...process.env };
  Object.assign(process.env, {
    ELEVENLABS_API_KEY: "test-key",
    LIVE_FEATURES: "ask",
  });
  try {
    const l = (await (await listen()).json()) as { available: boolean };
    assert.equal(l.available, false);
    const m = (await (
      await memory(new Request("https://example.test/api/voice-memory"))
    ).json()) as { provider: string };
    assert.equal(m.provider, "mock");
    process.env.LIVE_FEATURES = "ask-voice,voice-memory";
    assert.equal(
      ((await (await listen()).json()) as { available: boolean }).available,
      true,
    );
  } finally {
    for (const k of ["ELEVENLABS_API_KEY", "LIVE_FEATURES"])
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
  }
});
