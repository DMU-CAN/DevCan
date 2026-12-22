class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const fail = (status, message) => {
  throw new HttpError(status, message);
};
const json = (data, status = 200) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
function text(value, label, max, required = true) {
  if (
    typeof value !== "string" ||
    value.length > max ||
    (required && !value.trim())
  )
    fail(400, `${label} 항목을 확인해주세요.`);
  return value.trim();
}
async function body(request) {
  if (!request.headers.get("content-type")?.includes("application/json"))
    fail(415, "JSON 요청이 필요합니다.");
  const reader = request.body?.getReader();
  if (!reader) fail(400, "요청 내용이 없습니다.");
  let size = 0;
  const chunks = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 16384) {
      await reader.cancel();
      fail(413, "요청이 너무 큽니다.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    fail(400, "잘못된 JSON입니다.");
  }
}
export async function requireEditor(request, env) {
  const token = request.headers
    .get("Authorization")
    ?.match(/^Bearer ([A-Za-z0-9_]+)$/)?.[1];
  if (!token) fail(401, "GitHub 관리자 로그인이 필요합니다.");
  const response = await fetch(
    `https://api.github.com/repos/${env.GITHUB_REPO}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "DevCan-intake",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      redirect: "manual",
    },
  );
  if (!response.ok)
    fail(
      response.status === 401 ? 401 : 403,
      "저장소 권한 또는 조직 OAuth 앱 승인을 확인해주세요.",
    );
  const repo = await response.json();
  if (!repo.permissions?.push) fail(403, "저장소 관리자 권한이 필요합니다.");
}
export function validateRecruitment(input) {
  if (!input || !["open", "closed"].includes(input.status))
    fail(400, "모집 상태를 확인해주세요.");
  const result = { status: input.status };
  for (const [key, label, max] of [
    ["title", "모집 제목", 150],
    ["description", "모집 내용", 4000],
    ["period", "모집 기간", 300],
    ["eligibility", "지원 자격", 500],
    ["process", "전형 절차", 1000],
    ["fee", "회비 안내", 500],
    ["privacyNotice", "지원서 정보 제공 안내", 2000],
  ])
    result[key] = text(input[key], label, max);
  return result;
}
export function validateApplication(input) {
  if (!input || input.website || input.consent !== true)
    fail(400, "정보 제공 동의와 지원 내용을 확인해주세요.");
  const data = {};
  for (const [key, label, max] of [
    ["name", "이름", 80],
    ["studentId", "학번", 20],
    ["dept", "학과", 120],
    ["phone", "연락처", 30],
    ["interest", "관심 분야", 100],
    ["message", "지원 동기", 3000],
  ])
    data[key] = text(input[key], label, max);
  if (
    !/^\d{6,20}$/.test(data.studentId) ||
    !/^[+\d()\s-]{8,30}$/.test(data.phone)
  )
    fail(400, "학번 또는 연락처 형식을 확인해주세요.");
  return data;
}
async function getRecruitment(env) {
  const row = await env.DB.prepare(
    "SELECT * FROM recruitment WHERE id=1",
  ).first();
  return {
    ...JSON.parse(row.config),
    status: row.status,
    version: row.version,
  };
}
async function route(request, env) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  if (
    request.method !== "GET" &&
    request.headers.get("Origin") !== env.SITE_ORIGIN
  )
    fail(403, "허용되지 않은 요청 출처입니다.");
  if (url.pathname.startsWith("/admin/")) await requireEditor(request, env);
  if (url.pathname === "/recruitment" && request.method === "GET")
    return json({
      ...(await getRecruitment(env)),
      turnstileSiteKey: env.TURNSTILE_SITE_KEY || "",
    });
  if (url.pathname === "/admin/recruitment" && request.method === "GET")
    return json(await getRecruitment(env));
  if (url.pathname === "/admin/recruitment" && request.method === "PUT") {
    const input = await body(request);
    const data = validateRecruitment(input);
    if (!Number.isInteger(input.version))
      fail(400, "설정을 다시 불러와주세요.");
    const { status, ...config } = data;
    const result = await env.DB.prepare(
      "UPDATE recruitment SET status=?,config=?,version=version+1 WHERE id=1 AND version=?",
    )
      .bind(status, JSON.stringify(config), input.version)
      .run();
    if (!result.meta.changes)
      fail(409, "다른 곳에서 모집 설정이 바뀌었습니다. 새로고침해주세요.");
    return json(await getRecruitment(env));
  }
  if (url.pathname === "/admin/applications" && request.method === "GET") {
    const before = Number(
      url.searchParams.get("before") || Number.MAX_SAFE_INTEGER,
    );
    if (!Number.isSafeInteger(before) || before < 1)
      fail(400, "잘못된 조회 범위입니다.");
    const { results } = await env.DB.prepare(
      "SELECT id,student_id AS studentId,name,dept,phone,interest,message,recruitment_title AS recruitmentTitle,submitted_at AS submittedAt FROM applications WHERE id<? ORDER BY id DESC LIMIT 51",
    )
      .bind(before)
      .all();
    const count = await env.DB.prepare(
      "SELECT count(*) AS count FROM applications",
    ).first();
    return json({
      entries: results.slice(0, 50),
      total: count.count,
      next: results.length > 50 ? results[49].id : null,
    });
  }
  if (url.pathname === "/applications" && request.method === "POST") {
    const recruitment = await getRecruitment(env);
    if (recruitment.status !== "open") fail(403, "현재 모집이 마감되었습니다.");
    const input = await body(request);
    const data = validateApplication(input);
    if (!env.TURNSTILE_SECRET_KEY || !env.TURNSTILE_SITE_KEY)
      fail(503, "온라인 접수를 준비 중입니다.");
    const hour = Math.floor(Date.now() / 3600000);
    const hash = [
      ...new Uint8Array(
        await crypto.subtle.digest(
          "SHA-256",
          new TextEncoder().encode(
            `${hour}:${request.headers.get("CF-Connecting-IP") || ""}`,
          ),
        ),
      ),
    ]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    await env.DB.prepare("DELETE FROM submission_limits WHERE window<?")
      .bind(hour - 1)
      .run();
    const limit = await env.DB.prepare(
      "INSERT INTO submission_limits(client_hash,window,count) VALUES(?,?,1) ON CONFLICT(client_hash) DO UPDATE SET count=count+1 RETURNING count",
    )
      .bind(hash, hour)
      .first();
    if (limit.count > 20)
      fail(429, "접수 시도가 많습니다. 잠시 후 다시 시도해주세요.");
    const token = text(input.turnstileToken || "", "봇 방지 인증", 2048);
    const verification = await fetch(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
      {
        method: "POST",
        body: new URLSearchParams({
          secret: env.TURNSTILE_SECRET_KEY,
          response: token,
          remoteip: request.headers.get("CF-Connecting-IP") || "",
        }),
      },
    );
    const check = await verification.json();
    if (
      !check.success ||
      check.hostname !== new URL(env.SITE_ORIGIN).hostname ||
      check.action !== "application"
    )
      fail(400, "봇 방지 인증을 다시 진행해주세요.");
    const result = await env.DB.prepare(
      "INSERT INTO applications(student_id,name,dept,phone,interest,message,recruitment_title,consent) SELECT ?,?,?,?,?,?,?,1 WHERE EXISTS(SELECT 1 FROM recruitment WHERE id=1 AND status='open' AND version=?) ON CONFLICT(student_id) DO NOTHING",
    )
      .bind(
        data.studentId,
        data.name,
        data.dept,
        data.phone,
        data.interest,
        data.message,
        recruitment.title,
        recruitment.version,
      )
      .run();
    if (!result.meta.changes) {
      if ((await getRecruitment(env)).version !== recruitment.version)
        fail(409, "모집 안내가 변경됐습니다. 새로고침 후 다시 접수해주세요.");
      fail(
        409,
        "이미 접수된 학번입니다. 변경이 필요하면 동아리에 문의해주세요.",
      );
    }
    return json({ ok: true }, 201);
  }
  fail(404, "항목을 찾을 수 없습니다.");
}
export default {
  async fetch(request, env) {
    let response;
    try {
      if (
        request.headers.has("Origin") &&
        request.headers.get("Origin") !== env.SITE_ORIGIN
      )
        fail(403, "허용되지 않은 요청 출처입니다.");
      response = await route(request, env);
    } catch (error) {
      response = json(
        {
          error: error.status
            ? error.message
            : "요청을 처리하지 못했습니다. 잠시 후 다시 시도해주세요.",
        },
        error.status || 500,
      );
    }
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "no-store");
    headers.set("Vary", "Origin");
    if (request.headers.get("Origin") === env.SITE_ORIGIN)
      headers.set("Access-Control-Allow-Origin", env.SITE_ORIGIN);
    headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
    return new Response(response.body, { status: response.status, headers });
  },
};
