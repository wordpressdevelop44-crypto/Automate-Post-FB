// Unggah video mentah dan sajikan media dengan dukungan Range.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { send } from "../lib/http.mjs";

export function createFiles(ctx) {
  const { ROOT, RAW, readJson, writeJson } = ctx;

  async function upload(req, res, url) {
    const name = (url.searchParams.get("name") || "video.mp4").replace(/[^\w.\- ]+/g, "_");
    const duration = Math.floor(Number(url.searchParams.get("duration")));
    if (!/\.(mp4|mov|webm|mkv)$/i.test(name)) return send(res, 400, { error: "Format harus mp4, mov, webm, atau mkv." });
    if (!(duration > 0)) return send(res, 400, { error: "Durasi video tidak terbaca." });

    const tmp = path.join(RAW, `.upload-${Date.now()}.part`);
    const hash = crypto.createHash("sha256");
    const out = fs.createWriteStream(tmp);
    req.on("data", (c) => hash.update(c));
    req.pipe(out);
    await new Promise((resolve, reject) => {
      out.on("finish", resolve);
      out.on("error", reject);
      req.on("error", reject);
    });
    const sha = hash.digest("hex");
    const sources = readJson("sources.json");
    const dup = sources.find((s) => s.sha256 === sha);
    if (dup) {
      fs.unlinkSync(tmp);
      return send(res, 200, { duplicate: true, source: dup });
    }
    const file = `${sha.slice(0, 8)}-${name}`;
    fs.renameSync(tmp, path.join(RAW, file));
    const segLen = 15;
    const gap = duration >= 600 ? 30 : 10;
    const src = {
      id: "s" + sha.slice(0, 8), sha256: sha, name, file: `raw/${file}`, duration, segLen, gap,
      offset: Math.floor(Math.random() * (segLen + gap)), created: new Date().toISOString(), used: [],
    };
    sources.push(src);
    writeJson("sources.json", sources);
    send(res, 200, { duplicate: false, source: src });
  }

  function media(req, res, url) {
    const rel = decodeURIComponent(url.pathname.replace(/^\/media\//, ""));
    const full = path.resolve(path.join(ROOT, "assets", rel));
    if (!full.startsWith(path.join(ROOT, "assets") + path.sep) || !fs.existsSync(full))
      return send(res, 404, "Tidak ada", "text/plain");
    const size = fs.statSync(full).size;
    const type = full.endsWith(".webm") ? "video/webm" : "video/mp4";
    const range = req.headers.range;
    if (range) {
      const [s, e] = range.replace("bytes=", "").split("-");
      const start = Number(s) || 0;
      const end = e ? Number(e) : size - 1;
      res.writeHead(206, { "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes", "Content-Length": end - start + 1, "Content-Type": type });
      fs.createReadStream(full, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { "Content-Length": size, "Content-Type": type, "Accept-Ranges": "bytes" });
      fs.createReadStream(full).pipe(res);
    }
  }
  return { upload, media };
}
