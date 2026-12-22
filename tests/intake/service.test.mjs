import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import worker from "../../intake/index.js";
let mf, env;
const origin = "https://dmu-can.github.io";
const application = {
  name: "테스트",
  studentId: "20260001",
  dept: "컴퓨터소프트웨어공학과",
  phone: "010-1234-5678",
  interest: "웹",
  message: "함께 개발하고 싶습니다.",
  consent: true,
  turnstileToken: "test",
};
const request = (path, method = "GET", data, admin = false) =>
  worker.fetch(
    new Request("https://intake.test" + path, {
      method,
      headers: {
        Origin: origin,
        ...(data ? { "Content-Type": "application/json" } : {}),
        ...(admin ? { Authorization: "Bearer fake_token" } : {}),
      },
      ...(data ? { body: JSON.stringify(data) } : {}),
    }),
    env,
  );
before(async () => {
  mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: 'export default {fetch(){return new Response("test")}}',
      compatibilityDate: "2026-11-28",
      d1Databases: { DB: "intake-test" },
    }),
  );
  env = {
    DB: await mf.getD1Database("DB"),
    SITE_ORIGIN: origin,
    GITHUB_REPO: "DMU-CAN/DevCan",
    TURNSTILE_SITE_KEY: "test",
    TURNSTILE_SECRET_KEY: "fake-secret",
  };
  for (const sql of (await readFile("intake/migrations/0001.sql", "utf8"))
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean))
    await env.DB.prepare(sql).run();
});
after(async () => {
  await mf?.dispose();
});
function allow(
  t,
  check = {
    success: true,
    hostname: "dmu-can.github.io",
    action: "application",
  },
) {
  return t.mock.method(globalThis, "fetch", async (url) => {
    if (String(url).startsWith("https://api.github.com/"))
      return Response.json({ permissions: { push: true } });
    assert.equal(
      String(url),
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    );
    return Response.json(check);
  });
}
test("public routes never expose applications; unauthenticated and unapproved users cannot read them", async (t) => {
  const publicConfig = await (await request("/recruitment")).json();
  assert.equal(publicConfig.status, "closed");
  assert.ok(!JSON.stringify(publicConfig).includes("studentId"));
  assert.equal((await request("/admin/applications")).status, 401);
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ permissions: { push: false } }),
  );
  assert.equal(
    (await request("/admin/applications", "GET", null, true)).status,
    403,
  );
  const cors = await worker.fetch(
    new Request("https://intake.test/admin/applications", {
      headers: {
        Origin: "https://untrusted.test",
        Authorization: "Bearer fake_token",
      },
    }),
    env,
  );
  assert.equal(cors.status, 403);
  assert.equal(cors.headers.get("Access-Control-Allow-Origin"), null);
});
test("closed recruitment blocks submission and changing status/content requires authorization and matching version", async (t) => {
  assert.equal(
    (await request("/applications", "POST", application)).status,
    403,
  );
  const config = await (await request("/recruitment")).json();
  assert.equal(
    (await request("/admin/recruitment", "PUT", { ...config, status: "open" }))
      .status,
    401,
  );
  allow(t);
  assert.equal(
    (
      await request(
        "/admin/recruitment",
        "PUT",
        { ...config, status: "open", title: "새 모집 안내" },
        true,
      )
    ).status,
    200,
  );
  assert.equal(
    (await (await request("/recruitment")).json()).title,
    "새 모집 안내",
  );
  assert.equal(
    (
      await request(
        "/admin/recruitment",
        "PUT",
        { ...config, status: "closed" },
        true,
      )
    ).status,
    409,
  );
});
test("Turnstile and consent are enforced; valid applications are private and duplicates are rejected", async (t) => {
  allow(t, { success: true, hostname: "other.example", action: "application" });
  assert.equal(
    (await request("/applications", "POST", application)).status,
    400,
  );
  t.mock.restoreAll();
  allow(t);
  assert.equal(
    (await request("/applications", "POST", { ...application, consent: false }))
      .status,
    400,
  );
  assert.equal(
    (await request("/applications", "POST", application)).status,
    201,
  );
  assert.equal(
    (await request("/applications", "POST", application)).status,
    409,
  );
  const response = await request("/admin/applications", "GET", null, true);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  const data = await response.json();
  assert.equal(data.total, 1);
  assert.equal(data.entries[0].studentId, application.studentId);
});
test("closing recruitment while verification is running cannot accept a late application", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    await env.DB.prepare(
      "UPDATE recruitment SET status='closed',version=version+1 WHERE id=1",
    ).run();
    return Response.json({
      success: true,
      hostname: "dmu-can.github.io",
      action: "application",
    });
  });
  assert.equal(
    (
      await request("/applications", "POST", {
        ...application,
        studentId: "20260002",
      })
    ).status,
    409,
  );
  assert.equal(
    (await env.DB.prepare("SELECT count(*) AS count FROM applications").first())
      .count,
    1,
  );
});
test("oversized bodies are rejected before persistence", async () => {
  await env.DB.prepare("UPDATE recruitment SET status='open' WHERE id=1").run();
  assert.equal(
    (
      await request("/applications", "POST", {
        ...application,
        message: "x".repeat(20000),
      })
    ).status,
    413,
  );
});
