import { displaySplit } from "../lib/billing";
import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  Server,
  Users,
  Settings,
  Monitor,
  Receipt,
  Activity,
  LogOut,
  RefreshCw,
  ChevronRight,
  Boxes,
  Cpu,
  MemoryStick,
  IndianRupee,
  Power,
  Menu,
  X,
  Plus,
  ServerCog,
  ArrowRightLeft,
  Play,
  Square,
  RotateCcw,
  Trash2,
  Search,
  ArrowUpRight,
} from "lucide-react";
import {
  BarChart,
  Bar,
  CartesianGrid,
  Tooltip,
  XAxis,
  YAxis,
  ResponsiveContainer,
} from "recharts";
import { system as s, hourly } from "../lib/config/systemParameters";
import { auth, Login, Logo } from "./auth";
import { request, type Data, type NodeRow } from "./client";
import type { VM } from "../lib/billing";
import "./style.css";
const views = {
  Overview: LayoutDashboard,
  Compute: Monitor,
  Hosts: Server,
  Tenants: Users,
  Billing: Receipt,
  Events: Activity,
  Settings,
};
type View = keyof typeof views;
const money = (n: number) =>
  "₹" + (Math.round((n + Number.EPSILON) * 100) / 100).toFixed(2);
const pct = (v: number, m: number) => Math.round((100 * v) / m);
const date = (time: number | string) =>
  new Date(time).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
const cpu = (h: NodeRow) => pct(h.used_cpu, s.cpu),
  ram = (h: NodeRow) => pct(h.used_ram, s.ram);
function Status({ value }: { value: string }) {
  return (
    <span
      className={
        "status " +
        (["Online", "Running"].includes(value)
          ? "good"
          : value === "Stopped"
            ? "idle"
            : "")
      }
    >
      <i />
      {value}
    </span>
  );
}
function Empty({ children }: { children: React.ReactNode }) {
  return <div className="empty">{children}</div>;
}
function App() {
  const [id, session] = useState<string | null | undefined>(
    auth ? undefined : null,
  );
  useEffect(() => {
    const sub = auth?.onAuthStateChange((_, val) =>
      session(val?.user.id || null),
    );
    return () => sub?.data.subscription.unsubscribe();
  }, []);
  return id === undefined ? (
    <Empty>Connecting…</Empty>
  ) : id ? (
    <Console key={id} />
  ) : (
    <Login />
  );
}
function Console() {
  const [d, set] = useState<Data>(),
    [view, go] = useState<View>("Overview"),
    [drawer, toggle] = useState(false),
    [busy, b] = useState(false),
    [loading, l] = useState(false),
    [note, n] = useState(""),
    [error, f] = useState(""),
    [tenant, t] = useState(""),
    [modal, m] = useState<VM>(),
    [dialog, open] = useState(""),
    [health, h] = useState<any>();
  const seq = useRef(0);
  async function refresh() {
    const index = ++seq.current;
    l(true);
    try {
      const next: Data = await request("overview");
      next.tenants.sort((a, b) => a.name.localeCompare(b.name));
      if (index === seq.current) {
        set(next);
        t((old) => old || next.tenants[0]?.id);
        f("");
      }
    } catch (e: any) {
      if (index === seq.current) f(e.message);
    } finally {
      if (index === seq.current) l(false);
    }
  }
  useEffect(() => {
    refresh();
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, 30000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (note) {
      const timer = setTimeout(() => n(""), 6500);
      return () => clearTimeout(timer);
    }
  }, [note]);
  useEffect(() => {
    if (view === "Settings")
      request("health")
        .then(h)
        .catch((e) => h({ error: e.message }));
  }, [view]);
  function navigate(v: View) {
    go(v);
    toggle(false);
    window.scrollTo(0, 0);
  }
  async function mutate(path: string, body: object = {}, method = "POST") {
    if (busy) return;
    b(true);
    f("");
    n("");
    try {
      const result = await request(path, method, body);
      m(undefined);
      open("");
      n(
        result.reason ||
          ("moves" in result
            ? result.moves +
              " moved · " +
              result.saved * s.idleWatts +
              " W saved"
            : "launched" in result
              ? result.cpu +
                "% average CPU · " +
                (result.launched
                  ? "Launched " + result.launched
                  : "No scale-out needed")
              : "Changes saved."),
      );
      await refresh();
    } catch (e: any) {
      f(e.message);
    } finally {
      b(false);
    }
  }
  const alert =
    error || note ? (
      <div className={"toast " + (error ? "bad" : "")} role="alert">
        {error || note}
        <button
          aria-label="Close"
          onClick={() => {
            f("");
            n("");
          }}
        >
          <X />
        </button>
      </div>
    ) : null;
  if (!d)
    return (
      <div className="loading">
        <Logo />
        {error || "Reading cluster…"}
        {error && (
          <>
            <button onClick={refresh}>Retry</button>
            <button onClick={() => auth?.signOut()}>Sign out</button>
          </>
        )}
      </div>
    );
  const { profile, hosts, vms, events, settings, bills, tenants, groups } = d,
    admin = profile.role === "admin";
  const running = vms.filter((v) => v.state === "Running"),
    online = hosts.filter((h) => h.status === "Online");
  const total = (k: "used_cpu" | "used_ram") =>
    hosts.reduce((a, x) => a + x[k], 0);
  const tenantName = (id: string | null) =>
    tenants.find((x) => x.id === id)?.name || "System";
  const current = bills[tenant];
  const stats = [
    [Server, "Online hosts", online.length, "/ " + hosts.length],
    [
      Boxes,
      "Running VMs",
      running.length,
      "/ " + vms.filter((v) => v.state !== "Terminated").length,
    ],
    [Cpu, "vCPU in use", total("used_cpu"), "/ " + s.cpu * online.length],
    [
      MemoryStick,
      "RAM in use",
      total("used_ram"),
      "/ " + s.ram * online.length + " GB",
    ],
    [Users, "Tenants", tenants.length, ""],
    [
      IndianRupee,
      "Accrued cost",
      money(Object.values(bills).reduce((a, x) => a + x.cpu + x.ram, 0)),
      "",
    ],
  ] as const;
  const powerSaved = (hosts.length - online.length) * s.idleWatts;
  const provision = (
    <button className="primary" onClick={() => open("Provision VM")}>
      <Plus />
      Provision VM
    </button>
  );
  const tenantSelect = (
    <select
      aria-label="Tenant"
      value={tenant}
      onChange={(e) => t(e.target.value)}
    >
      {tenants.map((x) => (
        <option key={x.id} value={x.id}>
          {x.name}
        </option>
      ))}
    </select>
  );
  const action = (v: VM, action: string, targetHostId?: string) =>
    mutate("vms/" + v.id, { action, targetHostId }, "PATCH");
  const pages = {
    Overview: (
      <>
        <div className="stats">
          {stats.map(([Icon, title, value, unit]) => (
            <article className="panel" key={title}>
              <span>
                <Icon />
                {title}
              </span>
              <b>
                {value} <small>{unit}</small>
              </b>
            </article>
          ))}
        </div>
        <div className="split">
          <article className="panel">
            <div className="row">
              <h3>Host utilization</h3>
              <div className="legend">
                <i />
                vCPU <i />
                RAM
              </div>
            </div>
            <div className="chart">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={hosts.map((x) => ({
                    name: x.id,
                    vCPU: cpu(x),
                    RAM: ram(x),
                  }))}
                  margin={{ left: -18, top: 15, right: 8 }}
                >
                  <CartesianGrid
                    vertical={false}
                    stroke="#292929"
                    strokeDasharray="3 4"
                  />
                  <XAxis
                    dataKey="name"
                    tickLine={false}
                    axisLine={false}
                    dy={6}
                  />
                  <YAxis
                    domain={[0, 100]}
                    ticks={[0, 25, 50, 75, 100]}
                    unit="%"
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: "#ffffff06" }}
                    contentStyle={{
                      background: "#131313",
                      border: "1px solid #333",
                    }}
                  />
                  <Bar
                    isAnimationActive={false}
                    dataKey="vCPU"
                    fill="#df945e"
                    radius={[4, 4, 0, 0]}
                    barSize={26}
                  />
                  <Bar
                    isAnimationActive={false}
                    dataKey="RAM"
                    fill="#a8a7a5"
                    radius={[4, 4, 0, 0]}
                    barSize={26}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </article>
          <article className="panel">
            <div className="row">
              <h3>Cluster density</h3>
              <button onClick={() => navigate("Hosts")}>
                Hosts
                <ArrowUpRight />
              </button>
            </div>
            {hosts.map((x) => (
              <div className="density" key={x.id}>
                <span>{x.id}</span>
                <div>
                  {Array.from({ length: s.cpu }, (_, i) => (
                    <i key={i} className={i < x.used_cpu ? "lit" : ""} />
                  ))}
                </div>
                <small>
                  {x.used_cpu}/{s.cpu}
                </small>
              </div>
            ))}
            <small>Each cell represents one virtual CPU.</small>
          </article>
        </div>
        <article className="panel">
          <div className="row">
            <h3>Recent activity</h3>
            <button onClick={() => navigate("Events")}>
              All events <ArrowUpRight />
            </button>
          </div>
          {events.slice(0, 5).map((e) => (
            <div className="activity" key={e.id}>
              <Activity />
              <strong>{e.event_type.replaceAll("_", " ").toLowerCase()}</strong>
              <span>{vms.find((v) => v.id === e.vm_id)?.name || e.reason}</span>
              <small>{date(e.occurred_at)}</small>
            </div>
          ))}
          {!events.length && (
            <Empty>Provision a VM to start recording activity.</Empty>
          )}
        </article>
      </>
    ),
    Compute: (
      <Compute {...{ vms, admin, busy, action, tenantName }} migrate={m} />
    ),
    Hosts: (
      <>
        <div className="panel row wrap">
          <div>
            <h3>
              {online.length} of {hosts.length} hosts online
            </h3>
            <p>
              Estimated savings · {powerSaved} W /{" "}
              {((powerSaved * 24) / 1000).toFixed(1)} kWh per day at{" "}
              {s.idleWatts} W per idle host
            </p>
          </div>
          {admin && (
            <button disabled={busy} onClick={() => mutate("hosts/consolidate")}>
              <Boxes />
              Consolidate nodes
            </button>
          )}
        </div>
        <div className="nodes">
          {hosts.map((x) => (
            <article key={x.id} className="panel node">
              <div className="row">
                <ServerCog />
                <h3>{x.name}</h3>
                <Status value={x.status} />
                {admin && (
                  <button
                    title="Toggle power"
                    aria-label={"Toggle power " + x.id}
                    disabled={
                      busy ||
                      (x.status === "Online" && !!(x.running + x.stopped))
                    }
                    onClick={() =>
                      mutate(
                        "hosts/power",
                        {
                          hostId: x.id,
                          status:
                            x.status === "Online" ? "Powered Off" : "Online",
                        },
                        "PATCH",
                      )
                    }
                  >
                    <Power />
                  </button>
                )}
              </div>
              <small>
                {x.id} · {s.cores} physical cores · {x.running} running ·{" "}
                {x.stopped} stopped
              </small>
              {[
                [x.used_cpu, s.cpu, "vCPU", cpu(x)],
                [x.used_ram, s.ram, "GB RAM", ram(x)],
              ].map(([v, max, label, percent]) => (
                <div key={label} className="meter">
                  <div className="row">
                    <span>
                      {v} / {max} {label}
                    </span>
                    <small>
                      {Number(max) - Number(v)} free · {percent}%
                    </small>
                  </div>
                  <div>
                    <i style={{ width: percent + "%" }} />
                  </div>
                </div>
              ))}
            </article>
          ))}
        </div>
        <article className="panel">
          <h3>Utilization history</h3>
          <p>
            Latest changes, oldest to newest · Color shows the higher resource
            utilization.
          </p>
          {hosts.map((x) => (
            <div className="heat" key={x.id}>
              {x.id}
              <div>
                {d.snapshots
                  .filter((y) => y.host_id === x.id)
                  .map((y, i) => (
                    <i
                      tabIndex={0}
                      key={i}
                      title={
                        date(y.recorded_at) +
                        " · " +
                        y.cpu +
                        " vCPU / " +
                        y.ram +
                        " GB"
                      }
                      style={{
                        opacity:
                          0.1 + 0.9 * Math.max(y.cpu / s.cpu, y.ram / s.ram),
                      }}
                    />
                  ))}
              </div>
            </div>
          ))}
        </article>
        {admin && (
          <article className="panel">
            <div className="row">
              <h3>Auto-scaling groups</h3>
              <button onClick={() => open("Create group")}>
                <Plus />
                Create group
              </button>
            </div>
            <p>
              Evaluate the average vCPU reservation across online hosts. Each
              check above threshold launches one VM.
            </p>
            {groups.map((g) => (
              <div className="row borderrow" key={g.id}>
                <strong>{g.name}</strong>
                <span>
                  {tenantName(g.tenant_id)} · &gt;{g.threshold}% · Last{" "}
                  {g.last_cpu ?? "—"}%
                </span>
                <button
                  disabled={busy}
                  onClick={() => mutate("groups/" + g.id + "/evaluate")}
                >
                  Evaluate
                </button>
              </div>
            ))}
          </article>
        )}
      </>
    ),
    Tenants: (
      <article className="panel">
        <h3>Tenant accounts</h3>
        {tenants.map((x) => (
          <div className="row wrap borderrow" key={x.id}>
            <Users />
            <strong>{x.name}</strong>
            <span>
              {running.filter((v) => v.tenant_id === x.id).length} running ·{" "}
              {vms.filter((v) => v.tenant_id === x.id).length} total
            </span>
            <b>{money(bills[x.id].total)}</b>
            <button
              onClick={() => {
                t(x.id);
                navigate("Billing");
              }}
            >
              View bill <ChevronRight />
            </button>
          </div>
        ))}
      </article>
    ),
    Billing: (
      <>
        <div className="row panel wrap">
          <p>
            {money(s.rates.cpu)} / vCPU-hour &nbsp; · &nbsp;{" "}
            {money(s.rates.ram)} / GB-hour &nbsp; · &nbsp; Running time only
          </p>
          {admin && tenantSelect}
        </div>
        {current && (
          <>
            <div className="stats three">
              {[
                ["CPU cost", displaySplit(current).cpu],
                ["RAM cost", displaySplit(current).ram],
                ["Total bill", current.total],
              ].map(([k, v]) => (
                <article className="panel" key={k}>
                  {k}
                  <b>{money(+v)}</b>
                </article>
              ))}
            </div>
            <article className="panel">
              <h3>Usage by virtual machine</h3>
              <p>Expand a machine to inspect its running intervals.</p>
              {current.items.map(({ vm, ms, cpu, ram, total, intervals }) => (
                <details className="borderrow" key={vm.id}>
                  <summary>
                    <strong>{vm.name}</strong>
                    <span>{(ms / 1000).toFixed(1)} s</span>
                    <span>
                      CPU {money(displaySplit({ cpu, ram, total }).cpu)} · RAM{" "}
                      {money(displaySplit({ cpu, ram, total }).ram)}
                    </span>
                    <b>{money(total)}</b>
                  </summary>
                  {intervals.map((x, i) => (
                    <div key={i} className="row wrap interval">
                      <span>
                        {date(x.start)} → {x.live ? "Now" : date(x.end)}
                      </span>
                      <span>{x.end - x.start} ms</span>
                    </div>
                  ))}
                </details>
              ))}
              {!current.items.length && <Empty>No usage recorded.</Empty>}
            </article>
          </>
        )}
      </>
    ),
    Events: <Events {...{ events, vms, tenantName }} />,
    Settings: (
      <>
        <article className="panel">
          <h3>Allocation policy</h3>
          <p>
            Best-Fit minimizes combined normalized CPU and RAM slack. First-Fit
            uses host order.
          </p>
          <div className="flex gap-2 mt-5">
            {s.policies.map((x) => (
              <button
                className={x === settings.allocation_policy ? "active" : ""}
                disabled={!admin || busy || settings.allocation_policy === x}
                key={x}
                onClick={() =>
                  mutate("settings", { allocation_policy: x }, "PATCH")
                }
              >
                {x}
              </button>
            ))}
          </div>
        </article>
        <div className="nodes">
          <article className="panel">
            <h3>System parameters</h3>
            {Object.entries({
              "Physical hosts": s.hosts.length,
              "Cores per host": s.cores,
              "CPU overcommit": s.ratio + "×",
              "Virtual CPUs": s.cpu,
              "RAM cap": s.ram + " GB · strict",
            }).map(([k, v]) => (
              <div className="row borderrow" key={k}>
                {k}
                <b>{v}</b>
              </div>
            ))}
          </article>
          <article className="panel">
            <h3>OS image catalogue</h3>
            {s.images.map((x) => (
              <div key={x} className="borderrow flex gap-3">
                <Monitor />
                {x}
              </div>
            ))}
          </article>
        </div>
        <article className="panel">
          <div className="row">
            <h3>Deployment health</h3>
            <a href="/health" target="_blank">
              GET /health ↗
            </a>
          </div>
          <pre>{JSON.stringify(health, null, 2)}</pre>
        </article>
      </>
    ),
  };
  return (
    <div className="shell">
      <aside className={"sidebar " + (drawer ? "visible" : "")}>
        <Logo />
        <div className="eyebrow">WORKSPACE</div>
        {(Object.keys(views) as View[]).map((k) => {
          const Icon = views[k];
          return (
            <button
              className={view === k ? "selected" : ""}
              key={k}
              onClick={() => navigate(k)}
            >
              <Icon />
              {k}
            </button>
          );
        })}
        <div className="account">
          <span className="avatar">{profile.full_name[0]}</span>
          <span>
            {profile.full_name}
            <small>{profile.role}</small>
          </span>
          <button
            title="Sign out"
            aria-label="Sign out"
            onClick={() => auth?.signOut({ scope: "local" })}
          >
            <LogOut />
          </button>
        </div>
      </aside>
      {drawer && <div className="shade" onClick={() => toggle(false)} />}
      <main>
        <header>
          <button
            className="mobile"
            aria-label="Open navigation"
            onClick={() => toggle(true)}
          >
            <Menu />
          </button>
          <span>Console</span>
          <ChevronRight />
          {view}
          <div className="flex-1" />
          <span className="live">
            <i />
            eu-west-1
          </span>
          <button title="Refresh" aria-label="Refresh" onClick={refresh}>
            <RefreshCw className={loading ? "animate-spin" : ""} />
          </button>
        </header>
        <section className="content">
          <div className="row title">
            <h1>{view}</h1>
            {["Overview", "Compute"].includes(view) ? (
              provision
            ) : view === "Tenants" && admin ? (
              <button onClick={() => open("Create tenant")}>
                <Plus />
                Create tenant
              </button>
            ) : (
              <small>{settings.allocation_policy}</small>
            )}
          </div>
          {pages[view]}
        </section>
      </main>
      {(modal || dialog) && (
        <div
          className="overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !busy) {
              m(undefined);
              open("");
            }
          }}
        >
          <article role="dialog" className="panel dialog">
            <div className="row">
              <h3>{modal ? "Migrate " + modal.name : dialog}</h3>
              <button
                aria-label="Close dialog"
                onClick={() => {
                  m(undefined);
                  open("");
                }}
              >
                <X />
              </button>
            </div>
            {modal ? (
              <>
                {hosts
                  .filter((x) => x.id !== modal.host_id)
                  .map((x) => (
                    <div key={x.id} className="row borderrow">
                      <span>
                        {x.id}
                        <small className="block">
                          {s.cpu - x.used_cpu} vCPU · {s.ram - x.used_ram} GB
                          free
                        </small>
                      </span>
                      <button
                        disabled={busy || x.status !== "Online"}
                        onClick={() => action(modal, "migrate", x.id)}
                      >
                        {x.status === "Online" ? "Migrate" : "Offline"}
                      </button>
                    </div>
                  ))}
              </>
            ) : (
              <Provision
                {...{ hosts, dialog, busy }}
                select={admin ? tenantSelect : null}
                submit={(body) =>
                  mutate(
                    dialog === "Create tenant"
                      ? "tenants"
                      : dialog === "Create group"
                        ? "groups"
                        : "vms",
                    {
                      ...body,
                      ...(dialog !== "Create tenant"
                        ? { tenant_id: tenant }
                        : {}),
                    },
                  )
                }
              />
            )}
          </article>
        </div>
      )}
      {alert}
    </div>
  );
}
function Provision({
  hosts,
  dialog,
  select,
  submit,
  busy,
}: {
  hosts: NodeRow[];
  dialog: string;
  select: React.ReactNode;
  submit: (data: object) => void;
  busy: boolean;
}) {
  const [c, C] = useState(2),
    [r, R] = useState(4);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = Object.fromEntries(new FormData(e.currentTarget));
        submit(
          dialog === "Create tenant"
            ? { name: data.name }
            : {
                ...data,
                vcpu: c,
                ram_gb: r,
                threshold: Number(data.threshold || 50),
              },
        );
      }}
    >
      <label>
        Name
        <input
          autoFocus
          name="name"
          placeholder={dialog === "Create tenant" ? "Studio" : "web-01"}
          required
          maxLength={64}
        />
      </label>
      {dialog !== "Create tenant" && (
        <>
          {select && <label>Tenant{select}</label>}
          <label>
            Operating system
            <select name="os_image">
              {s.images.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label>
              vCPU
              <input
                required
                type="number"
                min="1"
                value={c || ""}
                onChange={(e) => C(+e.target.value)}
              />
            </label>
            <label>
              RAM (GB)
              <input
                required
                type="number"
                min="1"
                value={r || ""}
                onChange={(e) => R(+e.target.value)}
              />
            </label>
          </div>
          {dialog === "Create group" && (
            <label>
              CPU threshold (%)
              <input
                required
                type="number"
                min="1"
                max="100"
                name="threshold"
                defaultValue={50}
              />
            </label>
          )}
          <small>Available capacity · vCPU / GB</small>
          <div className="grid grid-cols-4 gap-2">
            {hosts.map((x) => (
              <div
                key={x.id}
                className={
                  "pill " +
                  (x.status === "Online" &&
                  s.cpu - x.used_cpu >= c &&
                  s.ram - x.used_ram >= r
                    ? "fits"
                    : "")
                }
              >
                {x.id}
                <br />
                {x.status === "Online"
                  ? s.cpu - x.used_cpu + " / " + (s.ram - x.used_ram)
                  : "Offline"}
              </div>
            ))}
          </div>
          <div className="row">
            Estimated rate <strong>{money(hourly(c, r))} / hr</strong>
          </div>
        </>
      )}
      <button disabled={busy} className="primary">
        {busy ? "Saving…" : dialog}
      </button>
    </form>
  );
}
function Compute({
  vms,
  admin,
  busy,
  action,
  migrate,
  tenantName,
}: {
  vms: VM[];
  admin: boolean;
  busy: boolean;
  action: (v: VM, a: string) => void;
  migrate: (v: VM) => void;
  tenantName: (id: string) => string;
}) {
  const [term, T] = useState(""),
    [state, S] = useState(""),
    [del, D] = useState("");
  const list = vms.filter(
    (x) =>
      (!state || x.state === state) &&
      [x.name, x.host_id, x.os_image, x.id, tenantName(x.tenant_id)]
        .join(" ")
        .toLowerCase()
        .includes(term.toLowerCase()),
  );
  return (
    <article className="panel">
      <div className="filters">
        <Search />
        <input
          placeholder="Search machines"
          value={term}
          onChange={(e) => T(e.target.value)}
        />
        <select
          aria-label="Filter state"
          value={state}
          onChange={(e) => S(e.target.value)}
        >
          <option value="">All states</option>
          {["Running", "Stopped", "Terminated"].map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </div>
      {list.map((v) => (
        <div className="machine borderrow" key={v.id}>
          <Monitor />
          <div>
            <h4 title={v.id}>{v.name}</h4>
            <small>
              {tenantName(v.tenant_id)} · {v.os_image}
            </small>
          </div>
          <div>
            {v.host_id}
            <small className="block">
              {v.vcpu} vCPU · {v.ram_gb} GB
            </small>
          </div>
          <Status value={v.state} />
          <div className="controls">
            {v.state !== "Terminated" &&
              (del === v.id ? (
                <>
                  <button
                    disabled={busy}
                    className="danger"
                    onClick={() => {
                      D("");
                      action(v, "terminate");
                    }}
                  >
                    Confirm termination
                  </button>
                  <button onClick={() => D("")}>Cancel</button>
                </>
              ) : (
                <>
                  {v.state === "Running" ? (
                    <button
                      disabled={busy}
                      title="Stop"
                      onClick={() => action(v, "stop")}
                    >
                      <Square />
                    </button>
                  ) : (
                    <button
                      disabled={busy}
                      title="Start"
                      onClick={() => action(v, "start")}
                    >
                      <Play />
                    </button>
                  )}
                  <button
                    disabled={busy}
                    title="Restart"
                    onClick={() => action(v, "restart")}
                  >
                    <RotateCcw />
                  </button>
                  {admin && v.state === "Running" && (
                    <button title="Migrate" onClick={() => migrate(v)}>
                      <ArrowRightLeft />
                    </button>
                  )}
                  <button title="Terminate" onClick={() => D(v.id)}>
                    <Trash2 />
                  </button>
                </>
              ))}
          </div>
        </div>
      ))}
      {!list.length && (
        <Empty>
          {vms.length
            ? "No matching machines."
            : "No virtual machines yet. Select Provision VM to get started."}
        </Empty>
      )}
    </article>
  );
}
function Events({
  events,
  vms,
  tenantName,
}: {
  events: Data["events"];
  vms: VM[];
  tenantName: (id: string | null) => string;
}) {
  const [term, T] = useState(""),
    [kind, K] = useState("");
  const names = new Map(vms.map((x) => [x.id, x.name]));
  const list = events.filter(
    (e) =>
      (!kind || e.event_type === kind) &&
      [...Object.values(e), names.get(e.vm_id || ""), tenantName(e.tenant_id)]
        .join(" ")
        .toLowerCase()
        .includes(term.toLowerCase()),
  );
  return (
    <article className="panel">
      <div className="filters">
        <Search />
        <input
          placeholder="Search events"
          value={term}
          onChange={(e) => T(e.target.value)}
        />
        <select
          aria-label="Event type"
          value={kind}
          onChange={(e) => K(e.target.value)}
        >
          <option value="">All events</option>
          {Array.from(new Set(events.map((e) => e.event_type))).map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </div>
      {list.map((e) => (
        <div key={e.id} className="event borderrow">
          <div>
            <strong>{e.event_type}</strong>
            <small className="block">
              #{e.id} · {date(e.occurred_at)}
            </small>
          </div>
          <div title={e.vm_id || ""}>
            {names.get(e.vm_id || "") || "—"}
            <small className="block">{tenantName(e.tenant_id)}</small>
          </div>
          <div>
            {e.prev_state || "—"} → {e.new_state || "—"}
            <small className="block">
              {e.source_host || "—"} → {e.dest_host || "—"}
            </small>
          </div>
          <small>{e.reason}</small>
        </div>
      ))}
      {!list.length && <Empty>No matching events.</Empty>}
    </article>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
