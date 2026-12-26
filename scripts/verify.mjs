import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
const env = process.env,
  base = process.argv[2] || "http://localhost:5198";
const client = () =>
  createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
async function login(slug) {
  const db = client(),
    { data, error } = await db.auth.signInWithPassword({
      email: slug + "@nimbuslab.local",
      password:
        slug === "admin" ? env.DEMO_ADMIN_PASSWORD : env.DEMO_TENANT_PASSWORD,
    });
  if (error) throw error;
  const call = async (path, method = "GET", body, expected = 200) => {
    const r = await fetch(base + "/api/" + path, {
      method,
      headers: {
        Authorization: "Bearer " + data.session.access_token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const out = await r.json();
    assert.equal(
      r.status,
      expected,
      path + " " + r.status + " " + (out.error ?? ""),
    );
    return out;
  };
  return { db, call };
}
const [admin, a, b] = await Promise.all(
  ["admin", "tenant-a", "tenant-b"].map(login),
);
const other = await b.call("me");
await a.call("tenants/" + other.tenant_id + "/bill", "GET", undefined, 403);
await a.call("settings", "PATCH", { allocation_policy: "First-Fit" }, 403);
await a.call("vms/bad", "PATCH", { action: "start" }, 400);
const { status } = await a.db
  .from("tenants")
  .insert({ name: "denied", slug: "denied" });
assert.equal(status, 403);
assert.equal((await fetch(base + "/api/me")).status, 401);
assert.equal((await admin.call("hosts")).hosts.length, 4);
console.log(
  "Verified authentication, direct-write denial, roles, cross-tenant billing, host list and malformed IDs.",
);
if (process.argv.includes("--empty-cluster")) {
  const v = {
    name: "acceptance-" + Date.now(),
    vcpu: 24,
    ram_gb: 32,
    os_image: "Ubuntu 24.04 LTS",
  };
  const created = [];
  try {
    const jobs = await Promise.allSettled(
      Array.from({ length: 6 }, async (_, i) => {
        const row = await a.call(
          "vms",
          "POST",
          { ...v, name: v.name + "-" + i },
          201,
        );
        created.push(row.id);
      }),
    );
    console.log(
      "Concurrent results:",
      jobs.map((j) => j.reason?.message?.split("\n")[0] ?? "ok"),
    );
    assert.equal(created.length, 4);
    assert.equal(
      jobs.filter((j) => j.reason?.message.includes("409")).length,
      2,
    );
    assert.equal(
      (await b.call("vms")).some((row) => created.includes(row.id)),
      false,
    );
    const [id, id2] = created;
    const act = (id, action) => a.call("vms/" + id, "PATCH", { action });
    const vm = await act(id, "stop");
    await act(id, "start");
    await act(id, "restart");
    const dest = await act(id2, "stop");
    await admin.call("vms/" + id, "PATCH", {
      action: "migrate",
      targetHostId: dest.host_id,
    });
    assert.notEqual(vm.host_id, dest.host_id);
    console.log("Live lifecycle and isolation verified.");
  } finally {
    for (const id of created)
      await a.call("vms/" + id, "PATCH", { action: "terminate" });
  }
}
