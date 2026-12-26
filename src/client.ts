import { auth } from "./auth";
import { bill, type VM, type EventRow } from "../lib/billing";
import { system } from "../lib/config/systemParameters";
export type NodeRow = (typeof system.hosts)[number] & {
  status: string;
  used_cpu: number;
  used_ram: number;
  running: number;
  stopped: number;
};
export type Data = {
  profile: {
    role: string;
    tenant_id: string | null;
    email: string;
    full_name: string;
  };
  hosts: NodeRow[];
  tenants: { name: string; id: string }[];
  settings: { allocation_policy: string };
  vms: VM[];
  events: EventRow[];
  snapshots: {
    host_id: string;
    cpu: number;
    ram: number;
    recorded_at: string;
  }[];
  bills: Record<string, ReturnType<typeof bill>>;
  groups: {
    id: string;
    name: string;
    threshold: number;
    last_cpu: number | null;
    tenant_id: string;
  }[];
};
export async function request(path: string, method = "GET", body?: object) {
  const session = (await auth?.getSession())?.data.session;
  const res = await fetch(path === "health" ? "/health" : "/api/" + path, {
    method,
    headers: {
      Authorization: "Bearer " + session?.access_token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "Request failed");
  return data;
}
