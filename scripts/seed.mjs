import { createClient } from "@supabase/supabase-js";
import { system as s } from "../lib/config/systemParameters.ts";
const env = process.env;
const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});
async function run(p) {
  const { data, error } = await p;
  if (error) throw error;
  return data;
}
await run(
  db.from("hosts").upsert(
    s.hosts.map((h) => ({
      ...h,
      physical_cpu: s.cores,
      cpu_overcommit_ratio: s.ratio,
      physical_ram_gb: s.ram,
    })),
    { ignoreDuplicates: true },
  ),
);
await run(
  db
    .from("system_settings")
    .upsert(
      { id: 1, allocation_policy: s.policies[0] },
      { ignoreDuplicates: true },
    ),
);
const { users } = await run(db.auth.admin.listUsers({ perPage: 1000 }));
for (const [slug, name] of [
  ["admin", "Administrator"],
  ["tenant-a", "Tenant A"],
  ["tenant-b", "Tenant B"],
]) {
  const admin = slug === "admin",
    email = slug + "@nimbuslab.local",
    password = admin ? env.DEMO_ADMIN_PASSWORD : env.DEMO_TENANT_PASSWORD;
  if (!password) throw Error("Missing sandbox passwords");
  const tenant = admin
    ? null
    : await run(
        db
          .from("tenants")
          .upsert({ name, slug }, { onConflict: "slug" })
          .select()
          .single(),
      );
  const user =
    users.find((x) => x.email === email) ??
    (
      await run(
        db.auth.admin.createUser({ email, password, email_confirm: true }),
      )
    ).user;
  await run(
    db
      .from("profiles")
      .upsert({
        id: user.id,
        email,
        full_name: name,
        role: admin ? "admin" : "tenant",
        tenant_id: tenant?.id ?? null,
      }),
  );
  console.log("Ready:", name);
}
