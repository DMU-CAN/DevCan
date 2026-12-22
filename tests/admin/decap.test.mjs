import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parse } from "yaml";
import {
  DecapAdapter,
  formData,
  imagePath,
} from "../../public/admin/decap-adapter.js";

const config = {
  ...parse(await readFile("public/admin/config.yml", "utf8")),
  base: "/DevCan/",
};
function fixture(overrides = {}) {
  const calls = [];
  const storage = new Map();
  const backend = {
    restoreUser: async (user) => user,
    authenticate: async (credentials) => ({ ...credentials, login: "editor" }),
    logout: async () => {},
    allEntriesByFolder: async (...args) => {
      calls.push(["entries", ...args]);
      return [
        {
          file: { path: "content/gallery/test.json" },
          data: '{"title":"테스트"}',
        },
      ];
    },
    getMedia: async (folder) => {
      calls.push(["media", folder]);
      return [{ path: "assets/images/test.png", name: "test.png" }];
    },
    getMediaFile: async (path) => {
      calls.push(["image", path]);
      return { url: "blob:test" };
    },
    getEntry: async () => ({ data: "old-data" }),
    persistEntry: async (...args) => {
      calls.push(["persist", ...args]);
    },
    deleteFiles: async (...args) => {
      calls.push(["delete", ...args]);
    },
    ...overrides,
  };
  const authenticator = {
    authenticate: (options, done) => {
      calls.push(["login", options]);
      done(null, { token: "fake-token" });
    },
  };
  const adapter = new DecapAdapter({
    config,
    backend,
    authenticator,
    storage: {
      getItem: (key) => storage.get(key),
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
  });
  return { adapter, calls, storage };
}

test("custom UI uses Decap authentication and its existing session format", async () => {
  const { adapter, calls, storage } = fixture();
  assert.equal(await adapter.restore(), null);
  assert.equal((await adapter.login()).login, "editor");
  assert.deepEqual(calls[0], [
    "login",
    { provider: "github", scope: "public_repo" },
  ]);
  assert.equal(JSON.parse(storage.get("decap-cms-user")).backendName, "github");
  assert.equal((await adapter.restore()).login, "editor");
  await adapter.logout();
  assert.equal(storage.size, 0);
});

test("collections and media resolve through Decap backend operations", async () => {
  const { adapter, calls } = fixture();
  assert.equal((await adapter.entries("gallery"))[0].data.title, "테스트");
  assert.deepEqual(calls[0], ["entries", "content/gallery", "json", 1]);
  assert.equal((await adapter.media())[0].name, "test.png");
  assert.equal(
    await adapter.image("/DevCan/assets/images/test.png"),
    "blob:test",
  );
  assert.equal(
    await adapter.image("/DevCan/assets/images/test.png"),
    "blob:test",
  );
  assert.equal(calls.filter((c) => c[0] === "image").length, 1);
});

test("save sends JSON and staged images together to Decap persistEntry", async () => {
  const { adapter, calls } = fixture();
  const data = {
    title: "한글 제목",
    thumbnail: "/DevCan/assets/images/test.webp",
    imageUrl: "/DevCan/assets/images/test.webp",
  };
  await adapter.persist({
    section: "gallery",
    original: { id: "existing", raw: "old-data" },
    data,
    uploads: [
      {
        path: "assets/images/test.webp",
        file: new Blob(["image"], { type: "image/webp" }),
      },
    ],
  });
  const [, entry, options] = calls.find((c) => c[0] === "persist");
  assert.equal(entry.dataFiles[0].path, "content/gallery/existing.json");
  assert.deepEqual(JSON.parse(entry.dataFiles[0].raw), data);
  assert.equal(entry.assets.length, 1);
  assert.equal(entry.assets[0].path, "assets/images/test.webp");
  assert.equal(typeof entry.assets[0].toBase64, "function");
  assert.equal(options.useWorkflow, false);
  assert.equal(options.collectionName, "activities");
  assert.equal(options.newEntry, false);
});

test("stale entry is not overwritten or deleted", async () => {
  const { adapter, calls } = fixture({
    getEntry: async () => ({ data: "someone-else-updated" }),
  });
  for (const remove of [false, true])
    await assert.rejects(
      adapter.persist({
        section: "gallery",
        original: { id: "existing", raw: "old-data" },
        data: { title: "Draft" },
        remove,
      }),
      /다른 곳에서/,
    );
  assert.ok(!calls.some((c) => ["persist", "delete"].includes(c[0])));
});

test("delete delegates only the entry file to Decap; shared photos stay intact", async () => {
  const { adapter, calls } = fixture();
  await adapter.persist({
    section: "projects",
    original: { id: "test", raw: "old-data", data: { title: "Test" } },
    remove: true,
  });
  assert.deepEqual(calls[0][1], ["content/projects/test.json"]);
});

test("UI maps configured fields, synchronizes image aliases and validates unsafe values", () => {
  const activities = config.collections.find((c) => c.name === "activities");
  const data = formData(
    activities,
    {
      title: "활동",
      date: "2026.12",
      category: "event",
      size: "normal",
      order: "3",
      tags: "사진, 동아리",
    },
    ["/DevCan/assets/images/test.png"],
    { custom: "keep" },
  );
  assert.equal(data.imageUrl, data.thumbnail);
  assert.equal(data.custom, "keep");
  assert.deepEqual(data.tags, ["사진", "동아리"]);
  assert.throws(() => formData(activities, data, []), /대표 사진/);
  assert.throws(() =>
    imagePath("https://untrusted.test/photo.png", config.base),
  );
  assert.throws(() => imagePath("assets/images/../../secret.png", config.base));
  assert.equal(
    imagePath("/DevCan/assets/images/test.png", "/"),
    "assets/images/test.png",
  );
  const projects = config.collections.find((c) => c.name === "portfolio");
  assert.throws(
    () =>
      formData(
        projects,
        {
          title: "P",
          year: "2026",
          category: "app",
          team: "CAN",
          desc: "Summary",
          order: "1",
          link: "javascript:alert(1)",
        },
        [],
      ),
    /링크/,
  );
});

test("portfolio galleries keep every ordered photo; member photos and site settings use their own schemas", async () => {
  const projects = config.collections.find(
    (collection) => collection.name === "portfolio",
  );
  const post = formData(
    projects,
    {
      title: "Gallery",
      year: "2026",
      category: "app",
      team: "CAN",
      desc: "Summary",
      order: "1",
    },
    [
      "/DevCan/assets/images/a.png",
      "/DevCan/assets/images/b.png",
      "/DevCan/assets/images/c.png",
    ],
  );
  assert.equal(post.thumbnail, "/DevCan/assets/images/a.png");
  assert.deepEqual(post.images, [
    "/DevCan/assets/images/b.png",
    "/DevCan/assets/images/c.png",
  ]);
  const members = config.collections.find(
    (collection) => collection.name === "members",
  );
  const member = formData(
    members,
    {
      name: "김테스트",
      role: "vp",
      roleLabel: "부회장",
      grade: "2학년",
      skills: "JS, Python",
      order: "1",
      bio: "안녕하세요",
    },
    ["/DevCan/assets/images/a.png"],
  );
  assert.equal(member.photoUrl, "/DevCan/assets/images/a.png");
  assert.equal(member.name, "김테스트");
  assert.deepEqual(member.skills, ["JS", "Python"]);
  assert.ok(!("thumbnail" in member));
  const settings = config.collections.find(
    (collection) => collection.name === "site_settings",
  );
  const original = JSON.parse(
    await readFile("content/settings/site.json", "utf8"),
  );
  assert.equal(
    formData(settings, { phone: "010-0000-0000" }, [], original).phone,
    "010-0000-0000",
  );
  assert.throws(
    () =>
      formData(settings, { github_url: "javascript:alert(1)" }, [], original),
    /SNS/,
  );
  const { adapter } = fixture();
  await assert.rejects(
    adapter.persist({
      section: "settings",
      original: { id: "site", raw: "old-data" },
      remove: true,
    }),
    /삭제할 수 없습니다/,
  );
});
