import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { system as s } from "../lib/config/systemParameters";
export const a = "00000000-0000-4000-8000-000000000001",
  b = "00000000-0000-4000-8000-000000000002";
export async function database() {
  const db = new PGlite();
  await db.exec(
    `create role authenticated;create role anon;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql as $$ select current_setting('app.uid',true)::uuid $$;`,
  );
  for (const file of ["001_initial_schema", "002_hardening_and_bonus"]) {
    try {
      await db.exec(
        readFileSync("supabase/migrations/" + file + ".sql", "utf8"),
      );
    } catch (e: any) {
      if (e.code !== "ENOENT") throw e;
    }
  }
  await db.exec(
    `insert into auth.users values('${a}'),('${b}');insert into tenants(id,name,slug) values('${a}','Tenant A','a'),('${b}','Tenant B','b');insert into profiles values('${a}','a','A','tenant','${a}'),('${b}','b','B','tenant','${b}');insert into system_settings(id,allocation_policy) values(1,'${s.policies[0]}');`,
  );
  for (const h of s.hosts)
    await db.query(
      "insert into hosts(id,name,physical_cpu,cpu_overcommit_ratio,physical_ram_gb) values($1,$2,$3,$4,$5)",
      [h.id, h.name, s.cores, s.ratio, s.ram],
    );
  return db;
}
