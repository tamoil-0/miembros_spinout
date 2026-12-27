import { createClient } from "@supabase/supabase-js";
import assert from "node:assert/strict";
const db = createClient(
  process.env.VITE_SUPABASE_URL,
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY,
);
const blocked = await db.from("spinout_members").select("id", { head: true });
assert.equal(blocked.status, 401);
const missing = await db.rpc("get_spinout_member", {
  p_id: crypto.randomUUID(),
});
assert.equal(missing.error, null);
assert.equal(missing.data, null);
const empty = await db.rpc("search_spinout_members", { p_query: "", p_open: false });
assert.equal(empty.error, null);
assert.deepEqual(empty.data, { suggestions: [] });
console.log("API anónima y búsqueda OK");