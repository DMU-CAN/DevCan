import { test } from "node:test";
import assert from "node:assert/strict";
import { photoList, carouselMarkup } from "../../js/carousel.js";
test("photo list preserves cover first and gallery order without duplicate cover", () => {
  assert.deepEqual(
    photoList({ thumbnail: "/a.png", images: ["/a.png", "/b.png", "/c.png"] }),
    ["/a.png", "/b.png", "/c.png"],
  );
  assert.deepEqual(photoList({ imageUrl: "/legacy.png" }), ["/legacy.png"]);
  assert.deepEqual(photoList({ photoUrl: "/profile.png" }), ["/profile.png"]);
});
test("single photos omit controls while galleries expose keyboard and labelled navigation", () => {
  assert.equal(carouselMarkup([], ""), "");
  assert.ok(!carouselMarkup(["/a.png"], "One").includes("data-carousel-next"));
  const gallery = carouselMarkup(["/a.png", "/b.png"], "<script>");
  assert.equal((gallery.match(/class="carousel-slide"/g) || []).length, 2);
  assert.ok(gallery.includes("data-carousel-next"));
  assert.ok(gallery.includes('tabindex="0"'));
  assert.ok(gallery.includes("&lt;script&gt;"));
  assert.ok(!gallery.includes("<script>"));
});
