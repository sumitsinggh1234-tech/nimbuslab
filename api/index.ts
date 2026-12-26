import type { IncomingMessage, ServerResponse } from "node:http";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { execFileSync } from "node:child_process";
import { system as s } from "../lib/config/systemParameters.js";
import { bill } from "../lib/billing.js";
import { allocate } from "../lib/allocation/allocator.js";
const name = z.string().trim().min(1).max(64);
const template = z.object({
  name,
  vcpu: z.number().int().positive().max(10000),
  ram_gb: z.number().int().positive().max(10000),
  os_image: z.enum(s.images),
  tenant_id: z.uuid().optional(),
});
const host = z.enum(s.hosts.map((h) => h.id));
class Failure extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
function check({ error, data }: any) {
  if (error)
    throw new Failure(
      error.code === "P0002"
        ? 404
        : error.code === "42501"
          ? 403
          : ["P0001", "23505", "23503"].includes(error.code)
            ? 409
            : 500,
      error.code === "23505"
        ? "Name already in use."
        : error.code === "P0001"
          ? error.message
          : error.code === "P0002"
            ? "Record not found."
            : "Database request failed.",
    );
  return data;
}
export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse,
) {
  const send = (value: unknown, status = 200) => {
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.end(JSON.stringify(value ?? { ok: true }));
  };
  try {
    const env = process.env,
      url = new URL(req.url!, "http://local"),
      method = req.method;
    const path =
      url.searchParams.get("route") || url.pathname.replace(/^\/(api\/)?/, "");
    const get = method === "GET",
      post = method === "POST",
      patch = method === "PATCH";
    if (path === "health" && get) {
      if (url.searchParams.get("ready") === "1") {
        const db = createClient(
          env.SUPABASE_URL!,
          env.SUPABASE_SERVICE_ROLE_KEY!,
          { auth: { persistSession: false } },
        );
        const { error, data } = await db
          .from("system_settings")
          .select("id")
          .eq("id", 1)
          .single();
        if (error || !data) throw new Failure(503, "Database unavailable.");
      }
      const commit = (
        env.VERCEL_GIT_COMMIT_SHA ||
        env.GIT_COMMIT_SHA ||
        (!env.VERCEL
          ? execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" })
          : "")
      ).slice(0, 7);
      if (!env.ROLL_NUMBER || !commit || env.PROBLEM_NUMBER !== "1")
        throw new Failure(503, "Missing deployment configuration.");
      return send({
        roll_no: env.ROLL_NUMBER,
        problem: Number(env.PROBLEM_NUMBER),
        commit,
      });
    }
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    if (!token) throw new Failure(401, "Sign in required.");
    const auth = { persistSession: false, autoRefreshToken: false };
    const db = createClient(env.SUPABASE_URL!, env.SUPABASE_ANON_KEY!, {
      auth,
      global: { headers: { Authorization: "Bearer " + token } },
    });
    const server = createClient(
      env.SUPABASE_URL!,
      env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth },
    );
    const {
      data: { user },
    } = await db.auth.getUser(token);
    if (!user) throw new Failure(401, "Session expired.");
    const profile = check(
      await db.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    );
    if (!profile) throw new Failure(403, "No console profile.");
    const admin = profile.role === "admin";
    function allow(ok: boolean) {
      if (!ok) throw new Failure(403, "Access denied.");
    }
    const rpc = async (fn: string, args: Record<string, unknown>) =>
      check(await server.rpc("rpc_" + fn, args));
    const rows = async (table: string, tenant?: string) => {
      const result: any[] = [];
      for (let i = 0; ; i += 1000) {
        let query = db
          .from(table)
          .select("*")
          .order("id")
          .range(i, i + 999);
        if (tenant) query = query.eq("tenant_id", tenant);
        const page = check(await query);
        result.push(...page);
        if (page.length < 1000) return result;
      }
    };
    const hosts = async () =>
      check(await server.from("host_stats").select("*").order("id"));
    const settings = async () =>
      check(await db.from("system_settings").select("*").single());
    const parts = path.split("/");
    if (get) {
      if (path === "me") return send(profile);
      if (path === "hosts")
        return send({ hosts: await hosts(), ...(await settings()) });
      if (path === "settings") return send(await settings());
      if (path === "hosts/snapshots")
        return send(
          check(
            await db
              .from("utilization_snapshots")
              .select("*")
              .order("id", { ascending: false })
              .limit(240),
          ).reverse(),
        );
      if (path === "events") return send((await rows("vm_events")).reverse());
      if (path === "vms") return send(await rows("virtual_machines"));
      if (path === "tenants") return send(await rows("tenants"));
      if (path === "groups") return send(await rows("scaling_groups"));
      if (/^tenants\/[^/]+\/bill$/.test(path)) {
        const t = z.uuid().parse(parts[1]);
        allow(admin || profile.tenant_id === t);
        if (
          !check(
            await db.from("tenants").select("id").eq("id", t).maybeSingle(),
          )
        )
          throw new Failure(404, "Unknown tenant.");
        const [machines, events] = await Promise.all([
          rows("virtual_machines", t),
          rows("vm_events", t),
        ]);
        return send(bill(machines, events));
      }
      if (path === "overview") {
        const [nodes, config, tenants, vms, events, snapshots, groups] =
          await Promise.all([
            hosts(),
            settings(),
            rows("tenants"),
            rows("virtual_machines"),
            rows("vm_events"),
            db
              .from("utilization_snapshots")
              .select("*")
              .order("id", { ascending: false })
              .limit(240)
              .then(check),
            rows("scaling_groups"),
          ]);
        const now = Date.now();
        return send({
          profile,
          hosts: nodes,
          settings: config,
          tenants,
          vms,
          events: [...events].reverse(),
          snapshots: snapshots.reverse(),
          groups,
          bills: Object.fromEntries(
            tenants.map((t) => [
              t.id,
              bill(
                vms.filter((v) => v.tenant_id === t.id),
                events.filter((e) => e.tenant_id === t.id),
                now,
              ),
            ]),
          ),
        });
      }
    }
    let body: any = req.body;
    if (!get && body === undefined) {
      let raw = "";
      for await (const part of req) {
        raw += part;
        if (raw.length > 16384) throw new Failure(400, "Body too large.");
      }
      body = JSON.parse(raw || "{}");
    }
    if (typeof body === "string") body = JSON.parse(body);
    if (path === "vms" && post) {
      const v = template.parse(body),
        t = z.uuid().parse(v.tenant_id ?? profile.tenant_id);
      allow(admin || profile.tenant_id === t);
      const [nodes, config] = await Promise.all([hosts(), settings()]);
      const preview = allocate(
        nodes,
        v.vcpu,
        v.ram_gb,
        config.allocation_policy,
      );
      const vm = await rpc("allocate_vm", {
        t,
        n: v.name,
        c: v.vcpu,
        r: v.ram_gb,
        image: v.os_image,
      });
      return send(
        {
          ...vm,
          reason:
            vm.host_id === preview.host?.id
              ? preview.reason
              : "Allocated to " + vm.host_id + " after capacity recheck.",
        },
        201,
      );
    }
    if (/^vms\/[^/]+$/.test(path) && patch) {
      const machine = z.uuid().parse(parts[1]),
        { action, targetHostId } = z
          .object({
            action: z.enum([
              "start",
              "stop",
              "restart",
              "terminate",
              "migrate",
            ]),
            targetHostId: host.optional(),
          })
          .parse(body);
      if (action === "migrate") {
        allow(admin);
        return send(
          await rpc("migrate_vm", {
            machine,
            target: host.parse(targetHostId),
          }),
        );
      }
      return send(
        await rpc("transition_vm", {
          machine,
          action,
          owner_id: admin ? null : profile.tenant_id,
        }),
      );
    }
    if (post || patch) {
      allow(admin);
      if (path === "tenants" && post)
        return send(await rpc("tenant", { n: name.parse(body?.name) }), 201);
      if (path === "settings" && patch)
        return send(
          await rpc("policy", {
            policy: z.enum(s.policies).parse(body?.allocation_policy),
          }),
        );
      if (path === "hosts/power" && patch)
        return send(
          await rpc("set_host_power", {
            target: host.parse(body?.hostId),
            power: z.enum(["Online", "Powered Off"]).parse(body?.status),
          }),
        );
      if (path === "hosts/consolidate" && post)
        return send(await rpc("consolidate_hosts", {}));
      if (path === "groups" && post) {
        const v = template
          .extend({
            tenant_id: z.uuid(),
            threshold: z.number().int().min(1).max(100),
          })
          .parse(body);
        return send(await rpc("group", { spec: v }), 201);
      }
      if (/^groups\/[^/]+\/evaluate$/.test(path) && post)
        return send(await rpc("evaluate", { gid: z.uuid().parse(parts[1]) }));
    }
    throw new Failure(404, "Unknown endpoint.");
  } catch (e) {
    if (e instanceof Failure) return send({ error: e.message }, e.status);
    if (e instanceof z.ZodError || e instanceof SyntaxError)
      return send(
        { error: "Invalid request. Check IDs and field values." },
        400,
      );
    send({ error: "Service unavailable." }, 500);
  }
}
