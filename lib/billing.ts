import { system } from "./config/systemParameters.js";
export type VM = {
  id: string;
  name: string;
  vcpu: number;
  ram_gb: number;
  tenant_id: string;
  state: string;
  host_id: string;
  os_image: string;
};
export type EventRow = {
  id: number;
  vm_id: string | null;
  prev_state: string | null;
  new_state: string | null;
  occurred_at: string;
  event_type: string;
  reason: string;
  source_host: string | null;
  dest_host: string | null;
  tenant_id: string | null;
};
export const round2 = (x: number) =>
  Math.round((x + Number.EPSILON) * 100) / 100;
function cost(cpuMs: number, ramMs: number) {
  const cpu = (cpuMs * system.rates.cpu) / 3600000,
    ram = (ramMs * system.rates.ram) / 3600000;
  return { cpu, ram, total: round2(cpu + ram) };
}
export function bill(vms: VM[], events: EventRow[], now = Date.now()) {
  const active = new Map<string, number>(),
    spans = new Map<string, { start: number; end: number; live: boolean }[]>();
  function close(id: string, end: number, live = false) {
    const start = active.get(id);
    if (start === undefined) return;
    const list = spans.get(id) ?? [];
    list.push({ start, end: Math.max(start, end), live });
    spans.set(id, list);
    active.delete(id);
  }
  for (const e of [...events].sort((a, b) => a.id - b.id)) {
    if (!e.vm_id || e.event_type === "VM_MIGRATED") continue;
    const time = Date.parse(e.occurred_at);
    close(e.vm_id, time);
    if (e.new_state === "Running") active.set(e.vm_id, time);
  }
  for (const id of active.keys()) close(id, now, true);
  let cpuMs = 0,
    ramMs = 0;
  const items = vms.map((vm) => {
    const intervals = spans.get(vm.id) ?? [],
      ms = intervals.reduce((n, i) => n + i.end - i.start, 0);
    cpuMs += ms * vm.vcpu;
    ramMs += ms * vm.ram_gb;
    return { vm, intervals, ms, ...cost(ms * vm.vcpu, ms * vm.ram_gb) };
  });
  return { items, ...cost(cpuMs, ramMs) };
}

// Distribute any residual paisa to the component with the larger fractional remainder.
// Retain raw components in API responses so totals across tenants stay exact.
export function displaySplit({
  cpu,
  ram,
  total,
}: {
  cpu: number;
  ram: number;
  total: number;
}) {
  const a = cpu * 100,
    b = ram * 100,
    lo = Math.floor(a),
    hi = Math.floor(b);
  const extra = Math.round(total * 100) - lo - hi;
  const cents = lo + (extra === 2 || (extra === 1 && a - lo >= b - hi) ? 1 : 0);
  return { cpu: cents / 100, ram: (Math.round(total * 100) - cents) / 100 };
}
