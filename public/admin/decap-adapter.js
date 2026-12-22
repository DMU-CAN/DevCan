// This adapter maps our UI to Decap's exported backend. It contains no GitHub HTTP client.
export const collectionNames = {
  gallery: "activities",
  projects: "portfolio",
  members: "members",
  settings: "site_settings",
};
const authKey = "decap-cms-user";

export function imagePath(value, base) {
  let path = String(value || "");
  if (path.startsWith(base + "assets/")) path = path.slice(base.length);
  else path = path.replace(/^\/(?:DevCan\/)?/, "");
  if (
    !/^assets\/images\/.+\.(?:png|jpe?g|webp|gif)$/i.test(path) ||
    /[\\?#]/.test(path) ||
    path.split("/").some((s) => s === ".." || s === ".")
  )
    throw new Error("저장소에서 사진을 선택해주세요.");
  return path;
}

export function formData(collection, values, paths, original = {}) {
  const data = { ...original };
  for (const field of collection.fields) {
    if (["image", "hidden"].includes(field.widget) || field.name === "images")
      continue;
    let value =
      values[field.name] ?? original[field.name] ?? field.default ?? "";
    if (field.widget === "list")
      value = Array.isArray(value)
        ? value
        : String(value)
            .split(",")
            .map((v) => v.trim())
            .filter(Boolean);
    else if (field.widget === "number") {
      value = Number(value);
      if (!Number.isSafeInteger(value) || value < 0)
        throw new Error(`${field.label}: 0 이상의 정수로 입력해주세요.`);
    } else value = String(value).trim();
    if (
      field.required !== false &&
      (value === "" || (Array.isArray(value) && !value.length))
    )
      throw new Error(`${field.label}을 입력해주세요.`);
    if (
      field.widget === "select" &&
      !field.options
        .map((v) => (typeof v === "object" ? v.value : v))
        .includes(value)
    )
      throw new Error(`${field.label}을 선택해주세요.`);
    data[field.name] = value;
  }
  if (paths.length > 20)
    throw new Error("사진은 최대 20장까지 추가할 수 있습니다.");
  if (collection.name === "members") {
    if (!paths.length) throw new Error("프로필 사진을 추가해주세요.");
    data.photoUrl = paths[0];
  } else if (collection.name === "site_settings") {
    data.title = "사이트 정보";
    for (const [key, value] of Object.entries(data))
      if (key.endsWith("_url") && value && !/^https?:\/\//i.test(value))
        throw new Error("SNS 링크는 https:// 또는 http://로 입력해주세요.");
    if (data.email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(data.email))
      throw new Error("이메일 주소를 확인해주세요.");
  } else if (collection.name === "activities") {
    if (!paths.length) throw new Error("대표 사진을 추가해주세요.");
    data.thumbnail = data.imageUrl = paths[0];
    data.images = paths.slice(1);
  } else {
    data.thumbnail = paths[0] || "";
    data.images = paths.slice(1);
  }
  if (data.link) {
    let url;
    try {
      url = new URL(data.link);
    } catch {
      throw new Error("링크는 http:// 또는 https://로 입력해주세요.");
    }
    if (!["http:", "https:"].includes(url.protocol))
      throw new Error("링크는 http:// 또는 https://로 입력해주세요.");
  }
  return data;
}

export class DecapAdapter {
  constructor({ config, backend, authenticator, storage }) {
    this.config = config;
    this.backend = backend;
    this.authenticator = authenticator;
    this.storage = storage;
    this.urls = new Map();
  }
  collection(section) {
    const collection = this.config.collections.find(
      (c) => c.name === collectionNames[section],
    );
    if (!collection) throw new Error("컬렉션 설정을 찾을 수 없습니다.");
    return collection;
  }
  async restore() {
    let user;
    try {
      user = JSON.parse(this.storage.getItem(authKey));
    } catch {
      this.storage.removeItem(authKey);
    }
    if (!user?.token || user.backendName !== "github") return null;
    try {
      return this.remember(await this.backend.restoreUser(user));
    } catch (error) {
      this.storage.removeItem(authKey);
      throw error;
    }
  }
  remember(user) {
    // Same session format as Decap's standard LocalStorageAuthStore.
    this.storage.setItem(
      authKey,
      JSON.stringify({ ...user, backendName: "github" }),
    );
    this.user = user;
    return user;
  }
  login() {
    return new Promise((resolve, reject) => {
      let finished = false;
      let timer;
      const finish = () => {
        finished = true;
        if (timer) clearInterval(timer);
      };
      try {
        this.authenticator.authenticate(
          { provider: "github", scope: "public_repo" },
          (error, credentials) => {
            finish();
            if (error) return reject(new Error(String(error)));
            this.backend
              .authenticate(credentials)
              .then((user) => resolve(this.remember(user)), reject);
          },
        );
        if (!finished)
          timer = setInterval(() => {
            const popup = this.authenticator.authWindow;
            if (!popup || popup.closed) {
              finish();
              reject(new Error("로그인 창이 닫혔습니다. 다시 로그인해주세요."));
            }
          }, 700);
      } catch {
        finish();
        reject(
          new Error("로그인 창을 열지 못했습니다. 팝업 차단을 해제해주세요."),
        );
      }
    });
  }
  async logout() {
    try {
      await this.backend.logout();
    } finally {
      this.storage.removeItem(authKey);
      this.user = null;
      this.clearImages();
    }
  }
  async entries(section) {
    const collection = this.collection(section);
    const entries = await this.backend.allEntriesByFolder(
      collection.folder,
      collection.extension || "json",
      1,
    );
    return entries.map((entry) => ({
      path: entry.file.path,
      id: entry.file.path
        .split("/")
        .pop()
        .replace(/\.json$/, ""),
      raw: entry.data,
      data: JSON.parse(entry.data),
    }));
  }
  async media() {
    return (await this.backend.getMedia(this.config.media_folder)).filter(
      (file) => /\.(?:png|jpe?g|webp|gif)$/i.test(file.path),
    );
  }
  async image(value) {
    const path = imagePath(value, this.config.base);
    if (!this.urls.has(path))
      this.urls.set(
        path,
        this.backend
          .getMediaFile(path)
          .then((file) => file.url || file.displayURL)
          .catch((error) => {
            this.urls.delete(path);
            throw error;
          }),
      );
    return this.urls.get(path);
  }
  clearImages() {
    for (const promise of this.urls.values())
      promise
        .then((url) => {
          if (typeof url === "string" && url.startsWith("blob:"))
            URL.revokeObjectURL(url);
        })
        .catch(() => {});
    this.urls.clear();
  }
  async persist({ section, original, data, uploads = [], remove = false }) {
    const collection = this.collection(section);
    if (remove && collection.delete === false)
      throw new Error("이 설정은 삭제할 수 없습니다.");
    if (!original && collection.create === false)
      throw new Error("기존 설정을 선택해 수정해주세요.");
    const id = original?.id || crypto.randomUUID();
    if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error("잘못된 글 경로입니다.");
    const path = `${collection.folder}/${id}.json`;
    if (original) {
      const latest = await this.backend.getEntry(path);
      if (latest.data !== original.raw)
        throw new Error(
          "다른 곳에서 이 글을 수정했습니다. 작성한 내용은 복사해두고, 창을 닫아 새로고침한 뒤 다시 편집해주세요.",
        );
    }
    const action = remove ? "Delete" : original ? "Update" : "Create";
    const message = `${action} ${collection.name}: ${data?.title || original?.data.title || id}`;
    if (remove) await this.backend.deleteFiles([path], message);
    else {
      const assets = uploads.map(({ path: assetPath, file }) => {
        if (
          imagePath(assetPath, this.config.base) !== assetPath ||
          file.size > 2 * 1024 * 1024
        )
          throw new Error("이미지 경로나 크기를 확인해주세요.");
        return {
          path: assetPath,
          fileObj: file,
          toBase64: () =>
            new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () =>
                resolve(String(reader.result).split(",")[1]);
              reader.onerror = () =>
                reject(new Error("사진을 읽지 못했습니다."));
              reader.readAsDataURL(file);
            }),
        };
      });
      // Decap owns blob uploads, the transactional commit and branch update.
      await this.backend.persistEntry(
        {
          dataFiles: [
            { path, slug: id, raw: JSON.stringify(data, null, 2) + "\n" },
          ],
          assets,
        },
        {
          newEntry: !original,
          collectionName: collection.name,
          useWorkflow: false,
          commitMessage: message,
        },
      );
    }
    return id;
  }
}
