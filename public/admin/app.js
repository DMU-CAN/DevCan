import { createDecap } from "./decap-runtime.js";
import { formData, imagePath } from "./decap-adapter.js";
import { photoList, carouselMarkup, initCarousels } from "../../js/carousel.js";
import { IntakePanel } from "./intake-panel.js";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const labels = {
  news: "CAN 소식",
  study: "스터디",
  event: "행사",
  project: "프로젝트",
  app: "앱 · 웹",
  game: "게임",
  hw: "하드웨어",
  env: "환경",
  normal: "기본",
  large: "넓게",
  tall: "세로로",
  president: "회장",
  vp: "부회장",
  general: "임원",
};
const state = {
  section: "gallery",
  entries: { gallery: [], projects: [], members: [], settings: [] },
  media: [],
  editing: null,
  images: [],
  dirty: false,
  busy: false,
  loading: false,
};
let cms;
let intake;
let previewVersion = 0;
let toastTimer;

function showError(error) {
  $("#errorText").textContent = error.message || String(error);
  $("#errorBanner").hidden = false;
}
function toast(message) {
  $("#toast").textContent = message;
  $("#toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    $("#toast").hidden = true;
  }, 4000);
}
function busy(value, message = "저장 중…") {
  state.busy = value;
  $$("button, input, select, textarea", $("#editorForm")).forEach((el) => {
    el.disabled = value;
  });
  $("#saveButton").textContent = value
    ? message
    : state.editing
      ? "수정 완료"
      : "등록하기";
}
function mediaHTML(path, title = "") {
  return `<img data-image="${esc(path)}" alt="${esc(title)}" loading="lazy">`;
}
function hydrateImages(root) {
  $$("img[data-image]", root).forEach((img) => {
    cms
      .image(img.dataset.image)
      .then((url) => {
        if (img.isConnected) img.src = url;
      })
      .catch(() => {
        if (img.isConnected) {
          img.alt = "사진을 불러오지 못했습니다";
          img.classList.add("image-error");
        }
      });
  });
}
function render() {
  const remote = ["recruitment", "applications"].includes(state.section);
  const collection = remote
    ? {
        label:
          state.section === "recruitment" ? "모집 안내·상태" : "온라인 지원서",
      }
    : cms.collection(state.section);
  $("#pageTitle").textContent = collection.label;
  $("#pageDescription").textContent = {
    gallery: "함께한 순간을 기록하고 공유하세요.",
    projects: "우리가 만든 결과물을 한곳에 모아보세요.",
    members: "CAN을 이끄는 사람들을 소개하세요.",
    settings: "홈페이지 하단의 연락처와 링크를 관리하세요.",
    recruitment: "모집 안내와 온라인 접수 상태를 관리하세요.",
    applications: "접수된 지원서를 관리자 권한으로 확인하세요.",
  }[state.section];
  $("#newButton").textContent =
    state.section === "members"
      ? "＋ 임원 추가"
      : state.section === "gallery"
        ? "＋ 사진 추가"
        : "＋ 프로젝트 추가";
  $("#newButton").hidden = remote || collection.create === false;
  $(".toolbar").hidden = false;
  $(".search").hidden = remote || state.section === "settings";
  $("#contentGrid").classList.toggle(
    "panel-mode",
    remote || state.section === "settings",
  );
  $$(".nav-item").forEach((button) => {
    button.classList.toggle("active", button.dataset.section === state.section);
    button.setAttribute(
      "aria-current",
      button.dataset.section === state.section ? "page" : "false",
    );
  });
  $("#galleryCount").textContent = state.entries.gallery.length;
  $("#projectsCount").textContent = state.entries.projects.length;
  $("#membersCount").textContent = state.entries.members.length;
  $(".bottom-note").hidden = remote;
  if (remote) {
    $("#resultCount").textContent = "";
    intake.show(state.section);
    return;
  }
  if (state.section === "settings") {
    $("#resultCount").textContent = "";
    $("#contentGrid").innerHTML = state.entries.settings
      .map(
        (entry) =>
          `<article class="settings-card"><h2>홈페이지 하단 정보</h2><p>${esc(entry.data.contact_name)} · ${esc(entry.data.phone)}</p><p>${esc(entry.data.room)}</p><p class="field-hint">연락처, 이메일, SNS 주소, 소개 문구, 제작자 표시를 수정할 수 있습니다.</p><button type="button" class="button primary" data-edit="${esc(entry.id)}">정보 수정</button></article>`,
      )
      .join("");
    return;
  }
  const search = $("#search").value.trim().toLocaleLowerCase();
  const category = $("#categoryFilter").value;
  const all = state.entries[state.section];
  const entries = all
    .filter(
      ({ data }) =>
        (category === "all" || (data.category || data.role) === category) &&
        `${data.title || data.name} ${(data.tags || data.skills || []).join(" ")}`
          .toLocaleLowerCase()
          .includes(search),
    )
    .sort((a, b) => (a.data.order ?? 99) - (b.data.order ?? 99));
  $("#resultCount").textContent = `${entries.length} / ${all.length}개`;
  $("#contentGrid").innerHTML =
    entries
      .map((entry) => {
        const item = entry.data;
        const path = item.thumbnail || item.imageUrl || item.photoUrl;
        const count = photoList(item).length;
        const title = item.title || item.name;
        return `<article class="content-card"><button class="card-edit" data-edit="${esc(entry.id)}" type="button" aria-label="${esc(title)} 수정"><div class="card-image">${path ? mediaHTML(path, title) : '<div class="card-placeholder">&lt;/&gt;<small>썸네일을 추가해보세요</small></div>'}<span class="card-category">${esc(item.roleLabel || labels[item.category] || item.category)}</span>${path ? `<span class="card-photo-count">${count}장</span>` : ""}</div><div class="card-content"><span class="card-date">${esc(item.date || item.period || item.year || item.grade)}</span><h2>${esc(title)}</h2><p class="card-description">${esc(item.bio || item.desc || item.team || "함께한 이야기를 남겨보세요.")}</p><div class="card-footer"><span class="card-tags">${esc((item.tags || item.skills || []).map((tag) => "#" + tag).join(" "))}</span><span>편집하기 ↗</span></div></div></button></article>`;
      })
      .join("") ||
    `<div class="empty-state"><strong>${all.length ? "검색 결과가 없습니다" : "아직 등록된 이야기가 없어요"}</strong><p>${all.length ? "다른 제목이나 태그로 검색해보세요." : "오른쪽 위 추가 버튼으로 첫 이야기를 남겨주세요."}</p></div>`;
  hydrateImages($("#contentGrid"));
}
function selectSection(section) {
  intake?.cancel();
  $("#saveNotice").hidden = true;
  state.section = section;
  $("#search").value = "";
  const categories = ["recruitment", "applications"].includes(section)
    ? []
    : cms
        .collection(section)
        .fields.find(
          (field) =>
            field.name === (section === "members" ? "role" : "category"),
        )?.options || [];
  $("#categoryFilter").hidden = !categories.length;
  $("#categoryFilter").innerHTML =
    '<option value="all">모든 분류</option>' +
    categories
      .map(
        (value) =>
          `<option value="${esc(value)}">${esc(labels[value] || value)}</option>`,
      )
      .join("");
  render();
}
async function refresh() {
  if (["recruitment", "applications"].includes(state.section)) {
    render();
    return;
  }
  if (state.loading) return;
  state.loading = true;
  $("#newButton").disabled = $("#refreshButton").disabled = true;
  $("#contentGrid").innerHTML = '<div class="skeleton"></div>'.repeat(3);
  $("#errorBanner").hidden = true;
  try {
    const [gallery, projects, members, settings, media] = await Promise.all([
      cms.entries("gallery"),
      cms.entries("projects"),
      cms.entries("members"),
      cms.entries("settings"),
      cms.media(),
    ]);
    state.entries = { gallery, projects, members, settings };
    state.media = media;
    render();
  } catch (error) {
    $("#contentGrid").innerHTML =
      '<div class="empty-state"><strong>목록을 불러올 수 없습니다</strong><p>새로고침을 눌러 다시 시도해주세요.</p></div>';
    showError(error);
  } finally {
    state.loading = false;
    $("#newButton").disabled = $("#refreshButton").disabled = false;
  }
}
function fieldHTML(field, data) {
  const value = data[field.name] ?? field.default ?? "";
  const required = field.required !== false ? " required" : "";
  const full =
    ["text", "list"].includes(field.widget) ||
    ["title", "team", "link"].includes(field.name)
      ? "full"
      : "";
  const label = `${esc(field.label)}${required ? " *" : ""}`;
  let control;
  if (field.widget === "select")
    control = `<select name="${field.name}"${required}>${field.options
      .map((option) => {
        const val = typeof option === "object" ? option.value : option;
        return `<option value="${esc(val)}"${val === value ? " selected" : ""}>${esc(labels[val] || val)}</option>`;
      })
      .join("")}</select>`;
  else if (field.widget === "text")
    control = `<textarea name="${field.name}"${required}>${esc(value)}</textarea>`;
  else
    control = `<input name="${field.name}" type="${field.widget === "number" ? "number" : field.name === "link" ? "url" : "text"}" value="${esc(Array.isArray(value) ? value.join(", ") : value)}"${field.widget === "number" ? ' min="0" step="1"' : ""}${required}>`;
  return `<label class="${full}">${label}${control}${field.name === "tags" ? "<small>쉼표로 구분해주세요. 예: 스터디, 웹개발</small>" : field.name === "body" ? "<small>줄바꿈을 그대로 표시합니다.</small>" : ""}</label>`;
}
function renderMedia() {
  $("#mediaCount").textContent = `${state.images.length}장`;
  $("#mediaGrid").innerHTML = state.images
    .map(
      (image, index) =>
        `<div class="media-item">${image.url ? `<img src="${esc(image.url)}" alt="선택한 사진 ${index + 1}">` : mediaHTML(image.path, `선택한 사진 ${index + 1}`)}<div class="media-item-footer">${index === 0 ? "<span>● 대표 이미지</span>" : `<button type="button" data-cover="${index}">대표로 지정</button>`}<button class="remove" type="button" data-remove="${index}" aria-label="사진 ${index + 1} 제외">×</button></div>${state.images.length > 1 ? `<div class="media-reorder"><button type="button" data-move="${index}" data-offset="-1" aria-label="사진 ${index + 1} 앞으로"${index === 0 ? " disabled" : ""}>←</button><span>${index + 1}</span><button type="button" data-move="${index}" data-offset="1" aria-label="사진 ${index + 1} 뒤로"${index === state.images.length - 1 ? " disabled" : ""}>→</button></div>` : ""}</div>`,
    )
    .join("");
  hydrateImages($("#mediaGrid"));
  const version = ++previewVersion;
  $("#galleryPreview").hidden = state.images.length < 2;
  $("#galleryPreview").innerHTML = "";
  if (state.images.length > 1)
    Promise.all(state.images.map((image) => image.url || cms.image(image.path)))
      .then((urls) => {
        if (version !== previewVersion) return;
        $("#galleryPreview").innerHTML = carouselMarkup(
          urls,
          "첨부 사진 미리보기",
        );
        initCarousels($("#galleryPreview"));
      })
      .catch(() => {});
}
function openEditor(id) {
  if (state.busy || state.loading) return;
  state.editing = id
    ? state.entries[state.section].find((entry) => entry.id === id)
    : null;
  const collection = cms.collection(state.section);
  const member = state.section === "members";
  const settings = state.section === "settings";
  const data = state.editing?.data || {
    date: new Date().toISOString().slice(0, 10).replaceAll("-", "."),
    year: String(new Date().getFullYear()),
  };
  state.dirty = false;
  $("#editorError").textContent = "";
  $("#editorTitle").textContent = settings
    ? "연락처·SNS 수정"
    : member
      ? "임원진 소개"
      : state.editing
        ? "글 수정"
        : "글쓰기";
  $("#editorEyebrow").textContent = collection.label;
  $("#saveButton").textContent = state.editing ? "수정 완료" : "등록하기";
  $("#deleteButton").hidden = !state.editing || collection.delete === false;
  $("#previewLink").hidden = !state.editing;
  if (state.editing)
    $("#previewLink").href = member
      ? `${cms.config.base}#members`
      : settings
        ? `${cms.config.base}#contact`
        : `${cms.config.base}${state.section === "gallery" ? "activities" : "portfolio"}/${state.editing.id}/`;
  $(".editor-media").hidden = settings;
  $(".writing-toolbar").hidden = settings;
  $("#mediaTitle").textContent = member ? "프로필 사진" : "첨부 사진";
  $("#mediaHint").textContent = member
    ? "소개에 표시할 프로필 사진 한 장을 선택해주세요."
    : "첫 사진이 대표 이미지입니다. 여러 장을 좌우로 넘겨볼 수 있습니다. 최대 20장까지 첨부하고 화살표로 순서를 바꿀 수 있어요.";
  $("#fileInput").multiple = !member;
  const images = settings ? [] : photoList(data);
  state.images = images.filter(Boolean).map((path) => ({ path }));
  const bodyName = member
    ? "bio"
    : state.section === "gallery"
      ? "desc"
      : "body";
  const content =
    data[bodyName] || (state.section === "projects" ? data.desc : "") || "";
  const titleName = member ? "name" : "title";
  $("#writingFields").innerHTML = settings
    ? '<p class="field-hint">홈페이지 하단 정보를 입력하세요. 사용하지 않는 SNS 링크는 비워두면 숨겨집니다.</p>'
    : `<label class="write-title"><span class="sr-only">${member ? "이름" : "제목"}</span><input name="${titleName}" aria-label="${member ? "이름" : "제목"}" placeholder="${member ? "이름" : "제목"}을 입력해주세요" value="${esc(data[titleName] || "")}" required maxlength="200"></label><label class="write-body"><span class="sr-only">${member ? "소개" : "본문"}</span><textarea name="${bodyName}" aria-label="${member ? "소개" : "본문"}" placeholder="${member ? "간단한 소개를 적어주세요." : "공유하고 싶은 이야기를 자유롭게 적어주세요."}"${state.section === "projects" ? " required" : ""}>${esc(content)}</textarea></label>`;
  $("#characterCount").textContent = `${content.length.toLocaleString()}자`;
  const mainFields = settings
    ? collection.fields.map((field) => field.name)
    : member
      ? ["role", "roleLabel", "grade", "skills"]
      : state.section === "gallery"
        ? ["category", "date", "tags"]
        : ["category", "year", "period", "team", "link", "tags"];
  const fields = collection.fields.filter(
    (field) =>
      !["hidden", "image"].includes(field.widget) &&
      !["images", "icon", titleName, bodyName].includes(field.name),
  );
  $("#fields").innerHTML = fields
    .filter((field) => mainFields.includes(field.name))
    .map((field) => fieldHTML(field, data))
    .join("");
  $("#extraFields").innerHTML = fields
    .filter((field) => !mainFields.includes(field.name))
    .map((field) =>
      fieldHTML(
        field.name === "desc"
          ? {
              ...field,
              required: false,
              label: "목록에 표시할 요약 (비우면 본문에서 자동 생성)",
            }
          : field,
        data,
      ),
    )
    .join("");
  $(".extra-settings").open = false;
  $(".extra-settings").hidden = settings;
  renderMedia();
  $("#editor").showModal();
}
function closeEditor(force = false) {
  if (
    state.busy ||
    (!force && state.dirty && !confirm("저장하지 않은 변경을 버릴까요?"))
  )
    return;
  $("#editor").close();
  for (const image of state.images)
    if (image.file) URL.revokeObjectURL(image.url);
  state.images = [];
  state.editing = null;
  state.dirty = false;
}
async function compress(file) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw new Error("JPG, PNG, WebP 파일을 선택해주세요.");
  if (file.size > 20 * 1024 * 1024)
    throw new Error("원본 사진은 파일당 20MB 이하여야 합니다.");
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas
      .getContext("2d")
      .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/webp", 0.84),
    );
    if (!blob || blob.size > 2 * 1024 * 1024)
      throw new Error("사진이 너무 큽니다. 더 작은 사진을 선택해주세요.");
    return new File([blob], `can-${crypto.randomUUID()}.webp`, {
      type: "image/webp",
    });
  } finally {
    bitmap.close();
  }
}
async function addFiles(files) {
  if (state.busy) return;
  const selected = [...files];
  if (!selected.length) return;
  if (
    state.section !== "members" &&
    state.images.length + selected.length > 20
  ) {
    $("#editorError").textContent = "사진은 최대 20장까지 추가할 수 있습니다.";
    return;
  }
  busy(true, "사진 준비 중…");
  $("#editorError").textContent = "";
  try {
    const prepared = [];
    for (const original of state.section === "members"
      ? selected.slice(0, 1)
      : selected) {
      const file = await compress(original);
      prepared.push({
        path: `${cms.config.base}${cms.config.media_folder}/${file.name}`,
        file,
        url: URL.createObjectURL(file),
      });
    }
    if (state.section === "members") {
      for (const old of state.images)
        if (old.file) URL.revokeObjectURL(old.url);
      state.images = prepared;
    } else state.images.push(...prepared);
    state.dirty = true;
    renderMedia();
  } catch (error) {
    $("#editorError").textContent = error.message;
  } finally {
    busy(false);
    $("#fileInput").value = "";
  }
}
function openLibrary() {
  if (state.busy) return;
  $("#libraryGrid").innerHTML =
    state.media
      .map(
        (file, index) =>
          `<button class="library-item" data-library="${index}" type="button">${mediaHTML(file.path, file.name)}<span>${esc(file.name)}</span></button>`,
      )
      .join("") || "<p>아직 업로드된 사진이 없습니다.</p>";
  $("#library").showModal();
  hydrateImages($("#libraryGrid"));
}
function useLibrary(index) {
  const file = state.media[index];
  if (!file || state.busy) return;
  const path = cms.config.base + imagePath(file.path, cms.config.base);
  if (state.section === "members") {
    for (const old of state.images) if (old.file) URL.revokeObjectURL(old.url);
    state.images = [{ path }];
  } else if (!state.images.some((image) => image.path === path)) {
    if (state.images.length >= 20) {
      toast("사진은 최대 20장까지 추가할 수 있습니다.");
      return;
    }
    state.images.push({ path });
  }
  state.dirty = true;
  renderMedia();
  $("#library").close();
}
async function save(event) {
  event.preventDefault();
  if (state.busy) return;
  $("#editorError").textContent = "";
  let data;
  try {
    const values = Object.fromEntries(new FormData($("#editorForm")));
    if (state.section === "projects" && !values.desc?.trim())
      values.desc = String(values.body || "")
        .trim()
        .slice(0, 180);
    data = formData(
      cms.collection(state.section),
      values,
      state.images.map((image) => image.path),
      state.editing?.data,
    );
  } catch (error) {
    $("#editorError").textContent = error.message;
    return;
  }
  busy(true);
  try {
    const uploads = state.images
      .filter((image) => image.file)
      .map((image) => ({
        path: imagePath(image.path, cms.config.base),
        file: image.file,
      }));
    await cms.persist({
      section: state.section,
      original: state.editing,
      data,
      uploads,
    });
    busy(false);
    closeEditor(true);
    saved("저장했습니다.");
    await refresh();
  } catch (error) {
    $("#editorError").textContent = error.message || String(error);
  } finally {
    busy(false);
  }
}
function saved(message) {
  toast(message);
  $("#saveNotice").innerHTML =
    `${esc(message)} 홈페이지에 반영 중입니다. <a href="https://github.com/${esc(cms.config.backend.repo)}/actions" target="_blank" rel="noopener">배포 상태 확인 ↗</a>`;
  $("#saveNotice").hidden = false;
}
async function removeEntry() {
  if (
    state.busy ||
    !state.editing ||
    !confirm(
      `“${state.editing.data.title || state.editing.data.name}” 항목을 삭제할까요? 다른 글에서도 사용할 수 있는 사진 원본은 유지됩니다.`,
    )
  )
    return;
  busy(true, "삭제 중…");
  try {
    await cms.persist({
      section: state.section,
      original: state.editing,
      remove: true,
    });
    busy(false);
    closeEditor(true);
    saved("삭제했습니다.");
    await refresh();
  } catch (error) {
    $("#editorError").textContent = error.message;
  } finally {
    busy(false);
  }
}
async function connected(user) {
  $("#identity").textContent = user.login || user.name;
  $("#loginView").hidden = true;
  $("#workspace").hidden = false;
  selectSection("gallery");
  await refresh();
}
function bind() {
  $$(".nav-item").forEach((button) => {
    button.onclick = () => {
      if (!state.loading) selectSection(button.dataset.section);
    };
  });
  $("#search").oninput = $("#categoryFilter").onchange = render;
  $("#refreshButton").onclick = refresh;
  $("#newButton").onclick = () => openEditor();
  $("#contentGrid").onclick = (event) => {
    const button = event.target.closest("[data-edit]");
    if (button) openEditor(button.dataset.edit);
  };
  $("#closeEditor").onclick = $("#cancelEditor").onclick = () => closeEditor();
  $("#editor").addEventListener("cancel", (event) => {
    event.preventDefault();
    closeEditor();
  });
  $("#editorForm").oninput = () => {
    state.dirty = true;
    const body = $("#writingFields textarea");
    $("#characterCount").textContent =
      `${(body?.value.length || 0).toLocaleString()}자`;
  };
  $("#editorForm").onsubmit = save;
  $("#deleteButton").onclick = removeEntry;
  $("#fileInput").onchange = (event) => addFiles(event.target.files);
  $("#insertPhotos").onclick = () => {
    if (!state.busy) $("#fileInput").click();
  };
  $("#dropzone").ondragover = (event) => {
    event.preventDefault();
    $("#dropzone").classList.add("dragover");
  };
  $("#dropzone").ondragleave = () =>
    $("#dropzone").classList.remove("dragover");
  $("#dropzone").ondrop = (event) => {
    event.preventDefault();
    $("#dropzone").classList.remove("dragover");
    addFiles(event.dataTransfer.files);
  };
  $("#mediaGrid").onclick = (event) => {
    if (state.busy) return;
    const cover = event.target.closest("[data-cover]");
    const remove = event.target.closest("[data-remove]");
    const move = event.target.closest("[data-move]");
    if (move) {
      const from = Number(move.dataset.move),
        to = from + Number(move.dataset.offset);
      if (to >= 0 && to < state.images.length) {
        const [image] = state.images.splice(from, 1);
        state.images.splice(to, 0, image);
      }
    }
    if (cover) {
      const [image] = state.images.splice(Number(cover.dataset.cover), 1);
      state.images.unshift(image);
    }
    if (remove) {
      const [image] = state.images.splice(Number(remove.dataset.remove), 1);
      if (image.file) URL.revokeObjectURL(image.url);
    }
    if (cover || remove || move) {
      state.dirty = true;
      renderMedia();
    }
  };
  $("#libraryButton").onclick = openLibrary;
  $("#closeLibrary").onclick = () => $("#library").close();
  $("#libraryGrid").onclick = (event) => {
    const button = event.target.closest("[data-library]");
    if (button) useLibrary(Number(button.dataset.library));
  };
  $("#logoutButton").onclick = async () => {
    await cms.logout();
    location.reload();
  };
  $("#exportButton").onclick = () => {
    const url = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            Object.fromEntries(
              Object.entries(state.entries).map(([key, entries]) => [
                key,
                entries.map((entry) => entry.data),
              ]),
            ),
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `can-content-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  window.addEventListener("beforeunload", (event) => {
    if (state.dirty || state.busy) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
  $("#loginButton").onclick = async () => {
    $("#loginButton").disabled = true;
    $("#loginError").textContent = "";
    try {
      await connected(await cms.login());
    } catch (error) {
      $("#loginError").textContent = error.message || String(error);
    } finally {
      $("#loginButton").disabled = false;
    }
  };
}
async function boot() {
  try {
    const response = await fetch("settings.json", { cache: "no-store" });
    if (!response.ok) throw new Error("관리자 설정을 불러오지 못했습니다.");
    cms = createDecap(await response.json());
    intake = new IntakePanel(
      cms.config,
      () => cms.backend.getToken(),
      showError,
    );
    bind();
    $("#actionsLink").href =
      `https://github.com/${cms.config.backend.repo}/actions`;
    const user = await cms.restore();
    if (user) await connected(user);
  } catch (error) {
    $("#loginError").textContent = error.message || String(error);
  }
}
boot();
