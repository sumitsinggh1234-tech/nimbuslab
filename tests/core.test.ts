import { beforeAll, beforeEach, afterAll, test, expect } from "vitest";
import { database, a, b } from "./db";
import { bill, type EventRow, type VM } from "../lib/billing";
import { allocate } from "../lib/allocation/allocator";
import { system as s } from "../lib/config/systemParameters";
let db: Awaited<ReturnType<typeof database>>;
beforeAll(async () => {
  db = await database();
}, 30000);
afterAll(async () => db?.close());
beforeEach(async () => {
  await db.exec(
    "reset role;truncate virtual_machines cascade;update hosts set status='Online';update system_settings set allocation_policy='Best-Fit'",
  );
});
const q = async (sql: string) => (await db.query<any>(sql)).rows;
const create = async (c = 2, r = 4, t = a) =>
  (
    await q(`select * from rpc_allocate_vm('${t}','test',${c},${r},'Ubuntu')`)
  )[0];
const act = async (id: string, x: string) =>
  (await q(`select * from rpc_transition_vm('${id}','${x}','${a}')`))[0];
const move = (id: string, h = "host-2") =>
  q(`select * from rpc_migrate_vm('${id}','${h}')`);
test("create", async () =>
  expect(await create()).toMatchObject({
    state: "Running",
    host_id: "host-1",
  }));
test("CPU", async () => expect(create(25)).rejects.toThrow("vCPU"));
test("RAM", async () => expect(create(1, 33)).rejects.toThrow("RAM"));
for (const policy of s.policies)
  test(policy, async () => {
    await move((await create()).id);
    await q("select rpc_policy('" + policy + "')");
    const host = allocate(
      await q("select * from host_stats"),
      1,
      1,
      policy,
    ).host;
    expect(host.id).toBe(policy === "Best-Fit" ? "host-2" : "host-1");
    expect((await create(1, 1)).host_id).toBe(host.id);
  });
test("stop releases both", async () => {
  const v = await create();
  expect((await act(v.id, "stop")).host_id).toBe(v.host_id);
  expect(
    (await q("select * from host_stats where id='host-1'"))[0],
  ).toMatchObject({ used_cpu: 0, used_ram: 0, stopped: 1 });
});
test("restart migrates or rejects", async () => {
  const v = await create();
  await act(v.id, "stop");
  await create(24);
  expect((await act(v.id, "restart")).host_id).toBe("host-2");
  await act(v.id, "stop");
  for (let i = 0; i < 3; i++) await create(24);
  await expect(act(v.id, "start")).rejects.toThrow("vCPU");
  await act(v.id, "terminate");
  await expect(act(v.id, "start")).rejects.toThrow("Terminated");
});
test("migration", async () =>
  expect((await move((await create()).id))[0].host_id).toBe("host-2"));
test("failed migration atomic", async () => {
  await create(24);
  const v = await create();
  await expect(move(v.id, "host-1")).rejects.toThrow("vCPU");
  expect(
    await q("select host_id from virtual_machines where id='" + v.id + "'"),
  ).toEqual([{ host_id: "host-2" }]);
  expect(
    await q("select * from vm_events where event_type='VM_MIGRATED'"),
  ).toHaveLength(0);
});
test("row policies protect VMs, billing events and mutations", async () => {
  await create();
  await create(1, 1, b);
  await db.exec("set app.uid='" + a + "';set role authenticated");
  try {
    for (const t of ["virtual_machines", "vm_events"])
      expect(await q("select tenant_id from " + t)).toEqual([{ tenant_id: a }]);
    await expect(q("delete from hosts")).rejects.toThrow("permission");
    await expect(create()).rejects.toThrow("permission");
  } finally {
    await db.exec("reset role");
  }
});
const vm = { id: "v", vcpu: 2, ram_gb: 4 } as VM;
const event = (id: number, new_state = "Running", time = id * 3600000) =>
  ({
    id,
    vm_id: "v",
    new_state,
    occurred_at: new Date(time).toISOString(),
  }) as EventRow;
test("no stopped charges", () =>
  expect(bill([vm], [event(0), event(1, "Stopped")], 9e6).total).toBe(8));
test("restart splits intervals", () => {
  const x = bill(
    [vm],
    [event(0), event(1), event(2, "Stopped"), event(3)],
    14400000,
  );
  expect(x.items[0].intervals).toHaveLength(3);
  expect(x.total).toBe(24);
});
test("rates", () =>
  expect(bill([vm], [event(0)], 3600000)).toMatchObject({
    cpu: 6,
    ram: 2,
    total: 8,
  }));
test("queued concurrent requests cannot exceed capacity", async () => {
  const results = await Promise.allSettled(
    Array.from({ length: 9 }, () => create(12, 16)),
  );
  expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(8);
  expect(
    await q("select * from host_stats where used_cpu>24 or used_ram>32"),
  ).toHaveLength(0);
});
test("millisecond aggregation", () =>
  expect(
    bill(
      [vm],
      Array.from({ length: 1000 }, (_, i) => event(i, "Running", i * 10)),
      10000,
    ).total,
  ).toBe(0.02));
test("packing logs moves, snapshots and savings", async () => {
  await create();
  await move((await create()).id);
  expect((await q("select rpc_consolidate_hosts() result"))[0].result).toEqual({
    moves: 1,
    saved: 3,
  });
  expect(
    (
      await q("select * from utilization_snapshots order by id desc limit 4")
    ).filter((h) => h.cpu > 0),
  ).toHaveLength(1);
});
test("idle keeps host-1", async () => {
  await q("select rpc_consolidate_hosts()");
  expect(await q("select id from hosts where status='Online'")).toEqual([
    { id: "host-1" },
  ]);
});
test("group evaluation launches one above threshold", async () => {
  const spec = {
    name: "pool",
    tenant_id: a,
    threshold: 10,
    vcpu: 2,
    ram_gb: 1,
    os_image: s.images[0],
  };
  const g = (
    await q("select * from rpc_group('" + JSON.stringify(spec) + "')")
  )[0];
  const evaluate = async () =>
    (await q("select rpc_evaluate('" + g.id + "') result"))[0].result;
  expect((await evaluate()).launched).toBeNull();
  await create(12);
  expect((await evaluate()).launched).toMatch(/^pool-/);
});
import { displaySplit, round2 } from "../lib/billing";
test("display components add up without raw rounding drift", () => {
  for (let ms = 1; ms < 3600000; ms += 391) {
    const x = bill([vm], [event(0)], ms),
      display = displaySplit(x);
    expect(round2(display.cpu + display.ram)).toBe(x.total);
  }
});
test("migrating does not interrupt metering", () => {
  const meter = bill(
    [vm],
    [
      event(0),
      { ...event(1), event_type: "VM_MIGRATED" },
      event(2, "Terminated"),
    ],
    14400000,
  );
  expect(meter.total).toBe(16);
  expect(meter.items[0].intervals).toHaveLength(1);
});
test("offline hosts reject allocations and can be restored after packing", async () => {
  const v = await create();
  await move(v.id);
  await act(v.id, "stop");
  await q("select rpc_consolidate_hosts()");
  await q("select rpc_set_host_power('host-2','Online')");
  expect((await act(v.id, "start")).host_id).toBe("host-2");
  await expect(
    q("select rpc_set_host_power('host-2','Powered Off')"),
  ).rejects.toThrow("empty");
});
