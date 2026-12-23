const fs = require("fs");
const path = require("path");

const BASE = process.env.BASE || "http://localhost:3100";
const KEY = process.env.KEY || "zpor-7c359ed2f7f3714d6a66222d632eda29";
const TEST_IMG = "https://picsum.photos/400/300.jpg";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(ep, params = "", depth = 0) {
  const t0 = Date.now();
  try {
    const res = await fetch(`${BASE}/api/zpor/${ep}?apikey=${KEY}${params ? "&" + params : ""}`, { signal: AbortSignal.timeout(60000) });
    if ((res.status === 429 || res.status === 403) && depth < 2) {
      const json = await res.json().catch(() => ({}));
      const wait = res.status === 403 ? 12000 : Math.max(3, Number(json.retryAfter || 5)) * 1000;
      await sleep(wait);
      return get(ep, params, depth + 1);
    }
    const ms = Date.now() - t0;
    const ctype = res.headers.get("content-type") || "";
    if (ctype.startsWith("image/") || ctype.startsWith("video/") || ctype.startsWith("audio/")) {
      const buf = Buffer.from(await res.arrayBuffer());
      return { ok: res.ok && buf.length > 100, ms, http: res.status, ctype, bytes: buf.length, binary: true };
    }
    const json = await res.json().catch(async () => ({ raw: (await res.text()).slice(0, 200) }));
    return { ok: res.ok && json.status !== false, ms, http: res.status, json };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, err: String(e.message || e).slice(0, 160) };
  }
}

async function postForm(ep, form, extraParams = "", depth = 0) {
  const t0 = Date.now();
  try {
    const res = await fetch(`${BASE}/api/zpor/${ep}?apikey=${KEY}${extraParams ? "&" + extraParams : ""}`, {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(60000)
    });
    if ((res.status === 429 || res.status === 403) && depth < 2) {
      const json = await res.json().catch(() => ({}));
      const wait = res.status === 403 ? 12000 : Math.max(3, Number(json.retryAfter || 5)) * 1000;
      await sleep(wait);
      return postForm(ep, form, extraParams, depth + 1);
    }
    const ms = Date.now() - t0;
    const ctype = res.headers.get("content-type") || "";
    if (ctype.startsWith("image/")) {
      const buf = Buffer.from(await res.arrayBuffer());
      return { ok: res.ok && buf.length > 100, ms, http: res.status, ctype, bytes: buf.length, binary: true };
    }
    const json = await res.json().catch(() => ({}));
    return { ok: res.ok && json.status !== false, ms, http: res.status, json };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, err: String(e.message || e).slice(0, 160) };
  }
}

function summarize(r) {
  if (r.binary) return `${r.ok ? "PASS" : "FAIL"} ${r.ms}ms http=${r.http} binary=${r.bytes}B ${r.ctype}`;
  const msg = r.err ? r.err : (r.json && (r.json.message || (r.json.data && r.json.data.message))) || "";
  const data = r.json && r.json.data ? JSON.stringify(r.json.data).slice(0, 220) : "";
  return `${r.ok ? "PASS" : "FAIL"} ${r.ms}ms http=${r.http} ${msg ? "| " + msg.slice(0, 120) : ""} ${data}`;
}

(async () => {
  const results = [];
  const run = async (name, p) => {
    const r = await p();
    await sleep(1100);
    results.push({ name, ...r });
    console.log(`${(r.ok ? "PASS" : "FAIL").padEnd(4)} ${name.padEnd(46)} ${summarize(r).slice(0, 200)}`);
  };

  console.log("======== REMOVER ========");
  await run("remover/removebackground (url)", () => get("remover/removebackground", `url=${encodeURIComponent(TEST_IMG)}`));
  await run("remover/removebackground (POST file)", async () => {
    const img = Buffer.from(await (await fetch(TEST_IMG)).arrayBuffer());
    const fd = new FormData();
    fd.append("file", new Blob([new Uint8Array(img)], { type: "image/jpeg" }), "test.jpg");
    return postForm("remover/removebackground", fd);
  });
  await run("remover/removehair (url)", () => get("remover/removehair", `url=${encodeURIComponent(TEST_IMG)}&strength=6`));
  await run("remover/removeclothes (url)", () => get("remover/removeclothes", `url=${encodeURIComponent(TEST_IMG)}&intensity=7`));
  await run("remover/removeemoji", () => get("remover/removeemoji", `text=${encodeURIComponent("Halo 🌟 dunia! Ini ✨ teks 😎 bersih")}`));

  console.log("\n======== MAKER ========");
  await run("maker/hdfoto (scale 2)", () => get("maker/hdfoto", `url=${encodeURIComponent(TEST_IMG)}&scale=2`));
  await run("maker/hdfoto (scale 4 png)", () => get("maker/hdfoto", `url=${encodeURIComponent(TEST_IMG)}&scale=4&format=png`));
  await run("maker/hdvideo (tiktok)", () => get("maker/hdvideo", `url=${encodeURIComponent("https://www.tiktok.com/@scout2015/video/6718335390845095173")}`));
  await run("maker/hdvideo (direct mp4)", () => get("maker/hdvideo", `url=${encodeURIComponent("https://download.samplelib.com/mp4/sample-5s.mp4")}`));

  console.log("\n======== RANDOM ========");
  await run("random/randmeme (json)", () => get("random/randmeme"));
  await run("random/randmeme (count=3)", () => get("random/randmeme", "count=3"));
  await run("random/randmeme (format=image)", () => get("random/randmeme", "format=image"));

  console.log("\n======== TOOLS / CDN ========");
  const upViaUrl = await get("tools/uploadcdn", `url=${encodeURIComponent(TEST_IMG)}`);
  results.push({ name: "tools/uploadcdn (via url)", ...upViaUrl });
  console.log(`${(upViaUrl.ok ? "PASS" : "FAIL").padEnd(4)} ${"tools/uploadcdn (via url)".padEnd(46)} ${summarize(upViaUrl).slice(0, 220)}`);
  const slugUrl = upViaUrl.json && upViaUrl.json.data && upViaUrl.json.data.url;
  if (slugUrl) {
    const t0 = Date.now();
    try {
      const res = await fetch(slugUrl, { signal: AbortSignal.timeout(45000) });
      const buf = Buffer.from(await res.arrayBuffer());
      const isPngJpg = buf.subarray(0, 4).toString("hex") === "89504e47" || buf[0] === 0xff;
      const r = { ok: res.ok && isPngJpg && buf.length > 1000, ms: Date.now() - t0, http: res.status, ctype: res.headers.get("content-type"), bytes: buf.length, binary: true };
      results.push({ name: "CDN proxy GET slug", ...r });
      console.log(`${(r.ok ? "PASS" : "FAIL").padEnd(4)} ${"CDN proxy GET " + slugUrl.replace(BASE, "").padEnd(46)} ${summarize(r)}`);
    } catch (e) {
      results.push({ name: "CDN proxy GET slug", ok: false, err: String(e).slice(0, 120) });
      console.log(`FAIL CDN proxy GET slug: ${e.message}`);
    }
  }
  await run("tools/uploadcdn (POST file)", async () => {
    const fd = new FormData();
    fd.append("file", new Blob([new Uint8Array(fs.readFileSync(__filename))], { type: "text/javascript" }), "test.js");
    return postForm("tools/uploadcdn", fd);
  });

  console.log("\n======== DOWNLOADER (baru) ========");
  await run("downloader/facebook", () => get("downloader/facebook", `url=${encodeURIComponent("https://www.facebook.com/watch/?v=10153231379946729")}`));
  await run("downloader/twitter", () => get("downloader/twitter", `url=${encodeURIComponent("https://twitter.com/9GAG/status/1661175429859012608")}`));
  await run("downloader/mediafire", () => get("downloader/mediafire", `url=${encodeURIComponent("https://www.mediafire.com/file/nyo9pkoafwka6i0/BANNER+MAULID+NABI+2025.rar/file")}`));
  await run("downloader/gdrive", () => get("downloader/gdrive", `url=${encodeURIComponent("https://drive.google.com/file/d/1zLdS3dK3Z0C3o8N4WqRq8A/view")}`));
  await run("downloader/github", () => get("downloader/github", `url=${encodeURIComponent("https://github.com/facebook/react")}`));
  await run("downloader/pinterest", () => get("downloader/pinterest", `url=${encodeURIComponent("https://id.pinterest.com/pin/568591498548692594/")}`));
  await run("downloader/capcut", () => get("downloader/capcut", `url=${encodeURIComponent("https://www.capcut.com/template-detail/7497638645038794768")}`));
  await run("downloader/snackvideo", () => get("downloader/snackvideo", `url=${encodeURIComponent("https://sck.io/p/M98giBj2")}`));
  await run("downloader/douyin", () => get("downloader/douyin", `url=${encodeURIComponent("https://www.douyin.com/video/7256984651137289483")}`));
  await run("downloader/videy", () => get("downloader/videy", `url=${encodeURIComponent("https://videy.co/v?id=abc123456")}`));
  await run("downloader/fdroid", () => get("downloader/fdroid", `url=${encodeURIComponent("https://f-droid.org/packages/eu.siacs.conversations/")}`));

  console.log("\n======== REGRESI (existing) ========");
  await run("search/youtube", () => get("search/youtube", `query=${encodeURIComponent("alan walker faded")}&limit=3`));
  await run("search/wikipedia", () => get("search/wikipedia", `query=${encodeURIComponent("Indonesia")}`));
  await run("info/gempa", () => get("info/gempa"));
  await run("tools/text2qr", () => get("tools/text2qr", `text=${encodeURIComponent("halo")}`));

  const pass = results.filter((r) => r.ok).length;
  const fail = results.filter((r) => !r.ok).length;
  console.log(`\n======== TOTAL: ${pass} PASS / ${fail} FAIL dari ${results.length} =======`);
  fs.writeFileSync("/home/z/my-project/temp/test-results.json", JSON.stringify(results.map(({ binary, json, ...r }) => r), null, 2));
})();
