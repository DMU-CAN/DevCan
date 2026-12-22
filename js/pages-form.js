const form = document.getElementById("contactForm");
const button = form?.querySelector('button[type="submit"]');
const status = document.getElementById("applicationStatus");
let api,
  config,
  widget,
  token = "",
  submitting = false;
const setStatus = (value) => {
  if (status) status.textContent = value;
};
function sync() {
  if (button) {
    button.disabled = submitting || config?.status !== "open" || !token;
    button.textContent = submitting
      ? "접수 중…"
      : config?.status === "open"
        ? "지원서 제출"
        : "모집이 마감되었습니다";
  }
}
function loadTurnstile(sitekey) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.onload = () => {
      widget = window.turnstile.render("#turnstileWidget", {
        sitekey,
        action: "application",
        callback: (value) => {
          token = value;
          sync();
        },
        "expired-callback": () => {
          token = "";
          sync();
        },
        "error-callback": () => {
          token = "";
          sync();
          setStatus("봇 방지 인증을 다시 진행해주세요.");
        },
      });
      resolve();
    };
    script.onerror = () =>
      reject(
        new Error("봇 방지 인증을 불러오지 못했습니다. 새로고침해주세요."),
      );
    document.head.append(script);
  });
}
async function init() {
  if (!form) return;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submitting || config?.status !== "open" || !token) return;
    submitting = true;
    sync();
    setStatus("");
    try {
      const data = Object.fromEntries(new FormData(form));
      data.consent = form.elements.consent.checked;
      data.turnstileToken = token;
      const response = await fetch(api + "/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 403) config.status = "closed";
        throw new Error(result.error || "접수하지 못했습니다.");
      }
      form.reset();
      setStatus("지원서를 접수했습니다. 입력하신 연락처로 안내드리겠습니다.");
    } catch (error) {
      setStatus(error.message);
    } finally {
      submitting = false;
      token = "";
      if (widget !== undefined) window.turnstile.reset(widget);
      sync();
    }
  });
  try {
    const runtime = await (
      await fetch("content/runtime.json", { cache: "no-store" })
    ).json();
    api = runtime.applicationsApi;
    if (!/^https:\/\/[a-z0-9.-]+$/.test(api))
      throw new Error("온라인 접수 설정을 확인해주세요.");
    const response = await fetch(api + "/recruitment", { cache: "no-store" });
    if (!response.ok) throw new Error("모집 정보를 불러오지 못했습니다.");
    config = await response.json();
    const title = document.querySelector(".recruit-text h2");
    if (title) title.textContent = config.title;
    const description = document.querySelector(".recruit-text>p");
    if (description) {
      description.textContent = config.description;
      description.style.whiteSpace = "pre-line";
    }
    const badge = document.createElement("span");
    badge.className = "recruitment-status " + config.status;
    badge.textContent = config.status === "open" ? "모집중" : "모집 완료";
    title?.before(badge);
    const groups = [...document.querySelectorAll(".recruit-list li")];
    ["period", "eligibility", "process", "fee"].forEach((key, index) => {
      const group = groups[index];
      if (!group) return;
      const p = group.querySelector("p");
      if (p) {
        p.textContent = config[key];
        p.style.whiteSpace = "pre-line";
      }
      group.querySelectorAll("p").forEach((element, i) => {
        if (i) element.remove();
      });
    });
    const consent = document.createElement("label");
    consent.className = "privacy-consent";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.name = "consent";
    checkbox.required = true;
    const wording = document.createElement("span");
    wording.textContent = config.privacyNotice;
    consent.append(checkbox, wording);
    form.insertBefore(consent, button);
    sync();
    if (config.status === "open" && config.turnstileSiteKey)
      await loadTurnstile(config.turnstileSiteKey);
    else
      setStatus(
        config.status === "closed"
          ? "현재 모집이 완료되어 지원서를 접수하지 않습니다."
          : "온라인 접수를 준비 중입니다.",
      );
  } catch (error) {
    setStatus(error.message);
    if (button) button.disabled = true;
  }
}
init();
