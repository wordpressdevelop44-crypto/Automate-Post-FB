import test from "node:test";
import assert from "node:assert/strict";
import { pickModel, FALLBACK_MODEL } from "../dashboard/models.mjs";

test("model: yang tersedia dipakai, yang tidak ada diganti hydrogen", () => {
  const list = ["gemini-helium-medium", FALLBACK_MODEL];
  assert.equal(pickModel("gemini-helium-medium", list), "gemini-helium-medium");
  assert.equal(pickModel("gemini-4-neon-medium", list), FALLBACK_MODEL);
  assert.equal(pickModel("gemini-4-neon-medium", [""]), "gemini-4-neon-medium"); // daftar tidak terbaca
});
