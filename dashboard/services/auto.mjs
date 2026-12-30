// Saklar utama "Otomatis": menyalakan/mematikan review, produksi, dan jadwal otomatis sekaligus,
// serta merangkum progres dan masalah untuk halaman Ringkasan.
export function createAuto(ctx, { prepare }) {
  const { readJson, writeJson, extractor, renderer, state } = ctx;
  const KEYS = ["autoReview", "autoProduce", "autoSchedule"];

  function start() {
    extractor.setSettings(Object.fromEntries(KEYS.map((k) => [k, true])));
    // Video yang gagal sebelum tahap penerbitan pasti belum tayang: dicoba lagi.
    const st = readJson("state.json");
    for (const v of Object.values(st)) if (v.send_failed && !v.send_failed.uploaded) delete v.send_failed;
    writeJson("state.json", st);
    // Render yang dulu dihentikan lewat tombol Berhenti diantrekan lagi.
    const batches = readJson("batches.json");
    for (const i of batches.flatMap((b) => b.items)) {
      if (!i.stopped) continue;
      if (i.status !== "rendered") { i.status = "ready"; delete i.error; }
      delete i.stopped;
      delete i.cancelled;
    }
    writeJson("batches.json", batches);
    // Teks untuk video mentah yang sudah ada langsung diambil. Gagal (stok cukup, daftar kosong) tidak apa.
    let extraction = "";
    try { extraction = extractor.startNeeded().launched ? "Ekstraksi teks berjalan." : "agy gagal dijalankan."; }
    catch (e) { extraction = e.message; }
    return { extraction };
  }

  function stop() {
    extractor.setSettings(Object.fromEntries(KEYS.map((k) => [k, false])));
    prepare.setQueue(false, "dihentikan pengguna");
    for (const j of extractor.listInbox()) {
      if (j.job.kind === "extract" && j.status === "running") { try { extractor.cancelJob(j.job.id); } catch { /* sudah selesai */ } }
    }
    for (const b of readJson("batches.json")) for (const i of b.items) {
      if (i.status !== "rendering") continue;
      try { renderer.cancelRender(b.id, i.account_id); } catch { continue; }
      const cur = readJson("batches.json");
      const item = cur.find((x) => x.id === b.id)?.items.find((x) => x.account_id === i.account_id);
      if (item) { item.stopped = true; writeJson("batches.json", cur); }
    }
  }

  function status() {
    const settings = extractor.settings();
    const jobs = extractor.listInbox().filter((j) => j.job.kind === "extract");
    const need = extractor.textNeed();
    // Nama tampilan sama seperti di halaman: nama kustom, lalu nama Page, lalu "Akun N".
    const profiles = ctx.fb.readProfiles();
    const names = Object.fromEntries(readJson("accounts.json").map((a) => [a.id, /^Akun \d+$/.test(a.name || "") ? profiles[a.id]?.name || a.name : a.name]));
    const warnings = [];

    const last = jobs[0];
    if (last && last.status !== "running") {
      const halted = /berhenti|gagal/i.test(last.job.chain_note) ? last.job.chain_note : "";
      const problem = last.error || last.job.problem || halted;
      if (problem) warnings.push({ title: `Ekstraksi teks ${names[last.job.account_id] || last.job.account_id} terhenti`, text: problem, go: "extract" });
    }
    const short = need.filter((n) => n.need > n.take);
    if (short.length) warnings.push({ title: "Daftar reel kurang", text: short.map((n) => `${names[n.account_id]}: kurang ${n.need - n.take} teks`).join(", ") + ". Kumpulkan atau tempel daftar reel.", go: "extract" });
    if (settings.autoSchedule && state.sendRetry) warnings.push({ title: "Jaringan bermasalah saat mengirim", text: state.sendRetry, go: "posts" });
    const failed = Object.values(readJson("state.json")).filter((v) => v.send_failed && v.status === "rendered");
    if (failed.length) warnings.push({ title: `${failed.length} video gagal dikirim dan dilewati`, text: failed.at(-1).send_failed.error, go: "queue" });
    for (const e of state.syncErrors || []) warnings.push({ title: `Status tayang ${names[e.accountId] || e.accountId} tidak bisa diperiksa`, text: e.reason, go: "accounts" });

    return {
      ...Object.fromEntries(KEYS.map((k) => [k, settings[k]])),
      extracting: jobs.filter((j) => j.status === "running").length,
      needText: need.reduce((n, x) => n + x.need, 0),
      sending: state.sending === true,
      warnings,
    };
  }

  return { start, stop, status };
}
