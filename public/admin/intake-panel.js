const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export class IntakePanel {
  constructor(config, getToken, showError) {
    this.origin = config.applications_api;
    this.getToken = getToken;
    this.showError = showError;
    this.version = 0;
  }
  cancel() {
    this.version++;
  }
  async request(path, options = {}) {
    if (!/^https:\/\/[a-z0-9.-]+$/.test(this.origin))
      throw new Error("접수 API 설정을 확인해주세요.");
    const token = await this.getToken();
    const response = await fetch(this.origin + path, {
      ...options,
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
      },
    });
    const data = await response.json();
    if (!response.ok)
      throw new Error(data.error || "접수 정보를 불러오지 못했습니다.");
    return data;
  }
  async show(section) {
    const version = ++this.version;
    const root = document.getElementById("contentGrid");
    root.innerHTML = '<p class="empty-state">불러오는 중…</p>';
    try {
      if (section === "recruitment") {
        const data = await this.request("/admin/recruitment");
        if (version !== this.version) return;
        root.innerHTML = `<form class="recruitment-editor" id="recruitmentEditor"><div class="section-heading"><h2>모집 안내</h2><strong class="status-pill">${data.status === "open" ? "모집중" : "모집 마감"}</strong></div><p class="field-hint">저장하면 모집 안내와 접수 상태에 바로 반영됩니다.</p><div class="fields"><label>모집 상태<select name="status"><option value="open"${data.status === "open" ? " selected" : ""}>모집중 · 온라인 접수 허용</option><option value="closed"${data.status === "closed" ? " selected" : ""}>모집 완료 · 접수 마감</option></select></label>${[
          ["title", "모집 제목", false],
          ["description", "모집 내용", true],
          ["period", "모집 기간", false],
          ["eligibility", "지원 자격", true],
          ["process", "전형 절차", true],
          ["fee", "회비 안내", true],
          ["privacyNotice", "지원서 정보 제공·동의 안내", true],
        ]
          .map(
            ([key, label, multiline]) =>
              `<label class="full">${label}${multiline ? `<textarea name="${key}" required>${esc(data[key])}</textarea>` : `<input name="${key}" value="${esc(data[key])}" required>`}</label>`,
          )
          .join(
            "",
          )}</div><p class="error" id="recruitmentError" role="alert"></p><button class="button primary" type="submit">모집 내용·상태 저장</button></form>`;
        document.getElementById("recruitmentEditor").onsubmit = async (
          event,
        ) => {
          event.preventDefault();
          const button = event.target.querySelector("button[type=submit]");
          button.disabled = true;
          try {
            await this.request("/admin/recruitment", {
              method: "PUT",
              body: JSON.stringify({
                ...Object.fromEntries(new FormData(event.target)),
                version: data.version,
              }),
            });
            if (version !== this.version) return;
            await this.show(section);
            document.getElementById("saveNotice").textContent =
              "모집 내용과 접수 상태를 저장했습니다.";
            document.getElementById("saveNotice").hidden = false;
          } catch (error) {
            document.getElementById("recruitmentError").textContent =
              error.message;
            button.disabled = false;
          }
        };
      } else {
        const data = await this.request("/admin/applications");
        if (version !== this.version) return;
        this.applications = data.entries;
        this.next = data.next;
        root.innerHTML = `<section class="applications-panel"><div class="section-heading"><h2>온라인 지원서 <span>${data.total}건</span></h2></div><p class="field-hint">지원서 개인정보는 관리자에게만 표시됩니다.</p><div id="applicationsList"></div><button class="button subtle" id="moreApplications" type="button">이전 지원서 더 보기</button></section>`;
        this.renderApplications();
        document.getElementById("applicationsCount").textContent = data.total;
        document.getElementById("moreApplications").onclick = async (event) => {
          event.target.disabled = true;
          try {
            const more = await this.request(
              "/admin/applications?before=" + this.next,
            );
            if (version !== this.version) return;
            this.applications.push(...more.entries);
            this.next = more.next;
            this.renderApplications();
          } catch (error) {
            this.showError(error);
          } finally {
            event.target.disabled = false;
          }
        };
      }
    } catch (error) {
      if (version === this.version) {
        root.innerHTML =
          '<div class="empty-state">접수 정보를 불러오지 못했습니다. 새로고침해주세요.</div>';
        this.showError(error);
      }
    }
  }
  renderApplications() {
    document.getElementById("applicationsList").innerHTML =
      this.applications
        .map(
          (item) =>
            `<article class="application-card"><header><h3>${esc(item.name)} <small>${esc(item.studentId)}</small></h3><span>${esc(new Date(item.submittedAt).toLocaleString("ko-KR"))}</span></header><p>${esc(item.dept)} · ${esc(item.phone)} · ${esc(item.interest)}</p><p class="field-hint">지원 모집: ${esc(item.recruitmentTitle)}</p><details><summary>지원 동기 보기</summary><p class="application-message">${esc(item.message)}</p></details></article>`,
        )
        .join("") ||
      '<p class="empty-state">아직 접수된 지원서가 없습니다.</p>';
    document.getElementById("moreApplications").hidden = !this.next;
  }
}
