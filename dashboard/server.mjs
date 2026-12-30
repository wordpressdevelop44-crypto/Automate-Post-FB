// Dashboard lokal. Jalankan: npm run dashboard  → http://localhost:4173
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createContext } from "./lib/context.mjs";
import { send } from "./lib/http.mjs";
import { createBatchService } from "./services/batches.mjs";
import { createPrepareService } from "./services/prepare.mjs";
import { createBackground } from "./services/background.mjs";
import { createAutoSchedule } from "./services/autoschedule.mjs";
import { createAuto } from "./services/auto.mjs";
import { createFiles } from "./services/files.mjs";
import { createFolderWatch } from "./services/folder.mjs";
import { libraryRoutes } from "./routes/library.mjs";
import { facebookRoutes } from "./routes/facebook.mjs";
import { pipelineRoutes } from "./routes/pipeline.mjs";

const ctx = createContext(path.dirname(fileURLToPath(import.meta.url)));
const batchSvc = createBatchService(ctx);
const prepare = createPrepareService(ctx, batchSvc);
const auto = createAuto(ctx, { prepare });
const background = createBackground(ctx);
const files = createFiles(ctx);
const folder = createFolderWatch(ctx);
const autoSchedule = createAutoSchedule(ctx);
const routes = [
  libraryRoutes(ctx, { batchSvc, prepare, files }),
  facebookRoutes(ctx, { background, autoSchedule }),
  pipelineRoutes(ctx, { prepare, auto }),
];

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    // Lindungi dari akses lintas situs (DNS rebinding / CSRF): hanya localhost.
    const hostOk = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || "");
    if (!hostOk) return send(res, 403, { error: "Host tidak diizinkan." });
    if (req.method !== "GET") {
      const origin = req.headers.origin;
      if (origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin))
        return send(res, 403, { error: "Origin tidak diizinkan." });
    }
    for (const handle of routes) {
      const r = await handle(req, res, url);
      if (r !== false) return;
    }
    send(res, 404, { error: "Tidak ditemukan." });
  } catch (e) {
    send(res, 400, { error: e.message });
  }
});

prepare.startQueueTimer();
background.start();
autoSchedule.start();
if (!process.env.DASH_NO_SYNC) {
  const sweep = () => { try { batchSvc.cleanup(); } catch (e) { console.error("pembersihan:", e.message); } };
  setTimeout(sweep, 5000);
  setInterval(sweep, 30000);
  folder.start();
}
server.listen(ctx.PORT, "127.0.0.1", () => console.log(`Dashboard: http://localhost:${ctx.PORT}`));
