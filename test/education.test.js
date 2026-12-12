// SiteGuard Education hub (scripts/lib/education.mjs). Same file in both sites.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { loadEducation, educationBody, seriesBody, educationCsp, educationJsonLd, videosForModule, relatedVideos, educationCounts, educationSummary } from "../scripts/lib/education.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const V = { provider: "youtube", youtube_id: "dQw4w9WgXcQ", title: "How to read a SWMS", description: "A short how-to.", upload_date: "2026-11-01" };
const G = (title, slug, videos) => ({ title, slug, videos });
const D = (groups) => ({ channel_name: "SiteGuard Education", channel_url: "https://www.youtube.com/channel/UCegFXOpYr0-gWG0t0H4as1Q", groups });
async function fixture(d, files = []) {
  const root = await mkdtemp(path.join(tmpdir(), "edu-"));
  await mkdir(path.join(root, "data"));
  await writeFile(path.join(root, "data/education.json"), JSON.stringify(d));
  for (const f of files) {
    await mkdir(path.dirname(path.join(root, f)), { recursive: true });
    await writeFile(path.join(root, f), "x");
  }
  return root;
}

test("every series has a tab, empty ones say so; a pasted YouTube link becomes a player with share links", async () => {
  const { edu, problems } = await loadEducation(await fixture(D([G("How-tos", "how-tos", [{ ...V, youtube_id: undefined, provider: undefined, youtube_url: "https://youtu.be/dQw4w9WgXcQ?si=x", download_url: "https://example.com/a.mp4" }]), G("Inductions", "inductions", [])])));
  assert.deepEqual(problems, []);
  const html = educationBody(edu);
  assert.match(html, /<a href="\/education\/how-tos\/">How-tos/);
  assert.match(html, /<a href="\/education\/inductions\/">Inductions<\/a>/);
  assert.match(html, /No videos in this series yet/);
  assert.match(html, /data-yt="dQw4w9WgXcQ"/);
  assert.match(html, /data-copy="https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ"/);
  assert.match(html, /href="https:\/\/example\.com\/a\.mp4" rel="noopener">Download/);
  const series = seriesBody(edu, "inductions");
  assert.match(series, /aria-current="page">Inductions/);
  assert.match(series, /No videos in this series yet/);
  assert.match(html, /href="https:\/\/www\.youtube\.com\/channel\/UCegFXOpYr0-gWG0t0H4as1Q" rel="noopener">Subscribe on YouTube/);
  assert.equal(educationJsonLd(edu, "https://x.example").itemListElement[0].item["@type"], "VideoObject");
  assert.deepEqual(educationCsp(edu).frame, ["https://www.youtube-nocookie.com"]);
});

test("a broken video or channel is reported and the video left out", async () => {
  const { edu, problems } = await loadEducation(await fixture({ ...D([G("How-tos", "how-tos", [{ ...V, youtube_id: "nope" }, { ...V, youtube_id: undefined, youtube_url: "https://vimeo.com/123" }]), G("x", "Bad Slug", [])]), channel_url: "https://example.com" }));
  assert.ok(problems.some((m) => /channel_url/.test(m)));
  assert.ok(problems.some((m) => /youtube_id/.test(m)));
  assert.ok(problems.some((m) => /youtube_url isn't a YouTube video link/.test(m)));
  assert.ok(problems.some((m) => /slug/.test(m)));
  assert.equal(edu.groups[0].videos.length, 0);
});

test("youtubeId reads every common YouTube link form", async () => {
  const { youtubeId } = await import("../scripts/lib/video.mjs");
  for (const u of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1", "https://youtu.be/dQw4w9WgXcQ", "https://youtube.com/shorts/dQw4w9WgXcQ", "https://www.youtube.com/embed/dQw4w9WgXcQ", "https://m.youtube.com/watch?v=dQw4w9WgXcQ"]) assert.equal(youtubeId(u), "dQw4w9WgXcQ", u);
  for (const u of ["https://vimeo.com/1", "not a url", "https://www.youtube.com/channel/UCegFXOpYr0-gWG0t0H4as1Q"]) assert.equal(youtubeId(u), null, u);
});

test("this site's education.json is valid: the five series in order, every video keyed by its code, posters on disk", async () => {
  const { edu, problems } = await loadEducation(ROOT);
  assert.deepEqual(problems, []);
  assert.deepEqual(edu.groups.map((g) => g.slug), ["about", "inductions", "toolbox-talks", "features", "how-tos"]);
  assert.deepEqual(edu.groups.map((g) => g.title), ["About SiteGuard", "Inductions", "Toolbox talks", "Features", "How-tos"]);
  assert.equal(edu.groups[3].intro, "Longer videos on the issues that matter on site.");
  const all = edu.groups.flatMap((g) => [...g.videos, ...g.waiting]);
  const raw = JSON.parse(await readFile(path.join(ROOT, "data/education.json"), "utf8")).groups.flatMap((g) => g.videos);
  assert.equal(all.length, raw.length, "every entry is either live or waiting");
  for (const v of all) {
    assert.match(v.code, /^SG-E-/, v.title);
    assert.doesNotMatch(v.code, /-SHT-/, "Shorts never go on the site");
    assert.doesNotMatch(`${v.title} ${v.description}`, /compliant|certified|guarantee|\$\s?\d/i, v.code);
    if (v.poster) assert.equal(v.poster, `/assets/video/thumbs/${v.code.toLowerCase()}.jpg`, v.code);
  }
  assert.match(educationSummary(edu), /^Education: \d+ live, \d+ waiting$/);
});

test("waiting videos (no youtube_url, no file): valid, hidden, not counted, not in the JSON-LD; upload_date needed only once published", async () => {
  const W = { code: "SG-E-SAF-TBT-GEN-012", title: "Scaffold tags", description: "A toolbox talk.", youtube_url: "", duration: "PT1M56S", poster: "/assets/video/thumbs/sg-e-saf-tbt-gen-012.jpg", modules: ["safety"] };
  const L = { ...V, code: "SG-E-SAF-TBT-GEN-013", title: "Mobile plant" };
  const thumb = "assets/video/thumbs/sg-e-saf-tbt-gen-012.jpg";
  const { edu, problems } = await loadEducation(await fixture(D([G("Toolbox talks", "toolbox-talks", [W, L]), G("Features", "features", [{ ...W, code: "SG-E-SAF-FEA-GEN-001" }])]), [thumb]));
  assert.deepEqual(problems, []);
  assert.deepEqual(educationCounts(edu), { live: 1, waiting: 2 });
  assert.equal(educationSummary(edu), "Education: 1 live, 2 waiting");
  const html = educationBody(edu);
  assert.doesNotMatch(html, /Scaffold tags/);
  assert.match(html, /Mobile plant/);
  assert.match(html, /Toolbox talks <span class="edu-count">1<\/span>/);
  assert.match(html, /<a href="\/education\/features\/">Features<\/a>/, "an all-waiting series has its tab, with no count");
  assert.match(seriesBody(edu, "features"), /No videos in this series yet/);
  assert.equal(educationJsonLd(edu, "https://x.example").itemListElement.length, 1);
  assert.equal(educationJsonLd(edu, "https://x.example", "features"), null);
  assert.deepEqual(videosForModule(edu, "safety"), []);
  // The storefront serves the thumbnail from public/assets/.
  const store = await loadEducation(await fixture(D([G("Toolbox talks", "toolbox-talks", [W])]), [`public/${thumb}`]));
  assert.deepEqual(store.problems, []);
  // Published: upload_date now required, and a youtube_url must be a YouTube video link.
  const pub = await loadEducation(await fixture(D([G("Toolbox talks", "toolbox-talks", [{ ...W, youtube_url: "https://youtu.be/dQw4w9WgXcQ" }, { ...W, code: "SG-E-SAF-TBT-GEN-014", youtube_url: "https://vimeo.com/123", upload_date: "2026-12-01" }])]), [thumb]));
  assert.ok(pub.problems.some((m) => /SG-E-SAF-TBT-GEN-012.*upload_date/.test(m)), pub.problems.join("; "));
  assert.ok(pub.problems.some((m) => /SG-E-SAF-TBT-GEN-014.*youtube_url isn't a YouTube video link/.test(m)), pub.problems.join("; "));
  assert.equal(educationCounts(pub.edu).live + educationCounts(pub.edu).waiting, 0);
  const ok = await loadEducation(await fixture(D([G("Toolbox talks", "toolbox-talks", [{ ...W, youtube_url: "https://youtu.be/dQw4w9WgXcQ", upload_date: "2026-12-01" }])]), [thumb]));
  assert.deepEqual(ok.problems, []);
  assert.deepEqual(educationCounts(ok.edu), { live: 1, waiting: 0 });
  assert.match(educationBody(ok.edu), /<img src="\/assets\/video\/thumbs\/sg-e-saf-tbt-gen-012\.jpg"/);
});

test("a missing poster file, a bad or repeated code fail the build", async () => {
  const W = { code: "SG-E-SAF-TBT-GEN-012", title: "Scaffold tags", description: "A toolbox talk.", poster: "/assets/video/thumbs/sg-e-saf-tbt-gen-012.jpg" };
  const { problems } = await loadEducation(await fixture(D([G("Toolbox talks", "toolbox-talks", [W, { ...W, poster: undefined }, { ...W, code: "TBT-12", poster: undefined }])])));
  assert.ok(problems.some((m) => /poster file \/assets\/video\/thumbs\/sg-e-saf-tbt-gen-012\.jpg is missing/.test(m)), problems.join("; "));
  assert.ok(problems.some((m) => /listed twice/.test(m)), problems.join("; "));
  assert.ok(problems.some((m) => /code must be the register code/.test(m)), problems.join("; "));
});

test("modules tag: Related videos on module pages, newest first; nothing when none is tagged; bad tags reported", async () => {
  const old = { ...V, youtube_id: "aaaaaaaaaaa", title: "Old", upload_date: "2026-01-01", modules: ["audit"] };
  const recent = { ...V, youtube_id: "bbbbbbbbbbb", title: "New", upload_date: "2026-12-01", modules: ["audit", "safety"] };
  const { edu, problems } = await loadEducation(await fixture(D([G("How-tos", "how-tos", [old, V]), G("Toolbox talks", "toolbox-talks", [recent])])));
  assert.deepEqual(problems, []);
  assert.deepEqual(videosForModule(edu, "audit").map((v) => v.title), ["New", "Old"]);
  assert.deepEqual(videosForModule(edu, "safety").map((v) => v.title), ["New"]);
  assert.match(relatedVideos(edu, "audit"), /<h2>Related videos<\/h2>[\s\S]*data-yt="bbbbbbbbbbb"[\s\S]*data-yt="aaaaaaaaaaa"/);
  assert.equal(relatedVideos(edu, "quality"), "");
  const bad = await loadEducation(await fixture(D([G("How-tos", "how-tos", [{ ...V, modules: "audit" }])])));
  assert.match(bad.problems.join(), /modules must be a list/);
});
