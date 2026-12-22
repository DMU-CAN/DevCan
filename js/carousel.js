const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export function photoList(item) {
  return [
    ...new Set(
      [
        item.thumbnail || item.imageUrl || item.photoUrl,
        ...(Array.isArray(item.images) ? item.images : []),
      ].filter((value) => typeof value === "string" && value),
    ),
  ];
}
export function carouselMarkup(photos, title = "", compact = false) {
  const images = [...new Set(photos.filter(Boolean))];
  if (!images.length) return "";
  return `<section class="can-carousel${compact ? " compact" : ""}" data-carousel role="region" aria-roledescription="사진 슬라이더" aria-label="${escape(title)} 사진"><div class="carousel-track" tabindex="0" aria-label="좌우 방향키로 사진 넘기기">${images.map((src, index) => `<figure class="carousel-slide" role="group" aria-roledescription="슬라이드" aria-label="${index + 1} / ${images.length}"><img src="${escape(src)}" alt="${escape(title)} 사진 ${index + 1}" loading="lazy" draggable="false"></figure>`).join("")}</div>${images.length > 1 ? `<button class="carousel-arrow prev" data-carousel-prev type="button" aria-label="이전 사진">‹</button><button class="carousel-arrow next" data-carousel-next type="button" aria-label="다음 사진">›</button><span class="carousel-counter" aria-live="polite">1 / ${images.length}</span><div class="carousel-dots" aria-label="사진 선택">${images.map((_, index) => `<button type="button" data-carousel-to="${index}" aria-label="${index + 1}번 사진" aria-pressed="${index === 0}"></button>`).join("")}</div>` : ""}</section>`;
}
export function initCarousels(root = document) {
  root.querySelectorAll("[data-carousel]").forEach((carousel) => {
    if (carousel.dataset.ready) return;
    carousel.dataset.ready = "true";
    const track = carousel.querySelector(".carousel-track");
    const slides = [...track.children];
    const dots = [...carousel.querySelectorAll("[data-carousel-to]")];
    const counter = carousel.querySelector(".carousel-counter");
    let index = 0;
    const update = () => {
      index = Math.max(
        0,
        Math.min(
          slides.length - 1,
          Math.round(track.scrollLeft / Math.max(track.clientWidth, 1)),
        ),
      );
      carousel.dataset.index = String(index);
      if (counter) counter.textContent = `${index + 1} / ${slides.length}`;
      dots.forEach((dot, i) =>
        dot.setAttribute("aria-pressed", String(i === index)),
      );
    };
    const go = (next) => {
      index = (next + slides.length) % slides.length;
      track.scrollTo({
        left: index * track.clientWidth,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
    };
    carousel.addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (!button || !carousel.contains(button)) return;
      event.stopPropagation();
      if (button.hasAttribute("data-carousel-prev")) go(index - 1);
      if (button.hasAttribute("data-carousel-next")) go(index + 1);
      if (button.hasAttribute("data-carousel-to"))
        go(Number(button.dataset.carouselTo));
    });
    track.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
        return;
      event.preventDefault();
      go(
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? slides.length - 1
            : index + (event.key === "ArrowRight" ? 1 : -1),
      );
    });
    track.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(() => {
      if (!carousel.isConnected) {
        observer.disconnect();
        return;
      }
      track.scrollTo({ left: index * track.clientWidth, behavior: "instant" });
    });
    observer.observe(track);
    update();
  });
}
if (typeof document !== "undefined") initCarousels();
