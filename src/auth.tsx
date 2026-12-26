import { system as s } from "../lib/config/systemParameters";
import { useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { ArrowRight, Copy, Eye, EyeOff, Terminal } from "lucide-react";
const env = import.meta.env;
export const auth =
  env.VITE_SUPABASE_URL?.startsWith("https://") && env.VITE_SUPABASE_ANON_KEY
    ? createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY).auth
    : null;
export function Logo() {
  return (
    <strong className="logo">
      <img width="30" src="/mark.svg" alt="" />
      NimbusLab
    </strong>
  );
}
function Cluster() {
  return (
    <svg
      className="cluster"
      viewBox="0 0 600 360"
      aria-label="Four simulated server stacks on a copper network"
      role="img"
    >
      <defs>
        <linearGradient id="top" x2="1" y2="1">
          <stop stopColor="#805033" />
          <stop offset=".5" stopColor="#402819" />
          <stop offset="1" stopColor="#21150f" />
        </linearGradient>
        <linearGradient id="side">
          <stop stopColor="#352016" />
          <stop offset="1" stopColor="#140e0b" />
        </linearGradient>
        <pattern id="net" width="84" height="42" patternUnits="userSpaceOnUse">
          <path
            d="M0 0L84 42M0 42L84 0"
            stroke="#cc8249"
            opacity=".2"
            strokeWidth=".65"
          />
        </pattern>
        <g id="blade" stroke="#c08151" strokeWidth=".85" strokeLinejoin="round">
          <path fill="url(#side)" d="M-76 0v17L0 55V38Z" />
          <path fill="#1a110d" d="M76 0v17L0 55V38Z" />
          <path fill="url(#top)" d="M0 -38L76 0 0 38 -76 0Z" />
          <path fill="none" stroke="#ffb275" d="M-76 0L0 38 76 0" />
          {Array.from({ length: 12 }, (_, i) => (
            <path
              key={i}
              transform={
                "translate(" + (-66 + i * 3) + " " + (10 + i * 1.5) + ")"
              }
              d="M0 0v7"
              stroke="#090909"
              strokeWidth="1.6"
            />
          ))}
          <path d="M-24 34l12 6M10 40l14 -7" stroke="#ffa463" strokeWidth="2" />
        </g>
      </defs>
      <rect width="600" height="360" fill="url(#net)" />
      <g fill="none" stroke="#e5995d" strokeWidth="1.2">
        <path d="M0 210L300 60 600 210M0 126L300 276 600 126M60 360L600 90M540 360L0 90" />
        <path strokeDasharray="2 5" d="M0 300L600 0M600 300L0 0" />
      </g>
      {[
        [300, 75],
        [132, 157],
        [468, 157],
        [300, 239],
      ].map(([x, y], j) => (
        <g key={j} transform={"translate(" + x + " " + y + ")"}>
          <path
            d="M0 13L95 61 0 109 -95 61Z"
            fill="#29190e"
            stroke="#ffad6c"
            opacity=".8"
          />
          {[2, 1, 0].map((i) => (
            <use href="#blade" key={i} y={i * 21} />
          ))}
          <path fill="none" stroke="#faab71" d="M-18 0L0 -9 18 0 0 9Z" />
          <text
            x="0"
            y="4"
            textAnchor="middle"
            fontSize="10"
            fontFamily="monospace"
            fill="#ffd4b1"
          >
            0{j + 1}
          </text>
        </g>
      ))}
    </svg>
  );
}
export function Login() {
  const [email, E] = useState(""),
    [pass, P] = useState(""),
    [open, O] = useState(false),
    [show, S] = useState(false),
    [error, F] = useState(""),
    [busy, B] = useState(false),
    [copied, C] = useState("");
  return (
    <div className="login">
      <header>
        <Logo />
        <button onClick={() => O(!open)} className="mono">
          <Terminal /> CREDENTIALS
        </button>
        {open && (
          <aside className="popover panel">
            <h3>Sandbox accounts</h3>
            <small>Demo data is shared. Use fictional information only.</small>
            {["admin", "tenant-a", "tenant-b"].map((k) => {
              const id = k + "@nimbuslab.local",
                pw =
                  k === "admin"
                    ? env.VITE_DEMO_ADMIN_PASSWORD
                    : env.VITE_DEMO_TENANT_PASSWORD;
              return (
                <div className="row" key={id}>
                  <span>{id}</span>
                  <button
                    onClick={() => {
                      E(id);
                      P(pw || "");
                      O(false);
                    }}
                  >
                    Fill
                  </button>
                  <button
                    title="Copy credentials"
                    onClick={async () => {
                      await navigator.clipboard.writeText(
                        id + "\n" + (pw || ""),
                      );
                      C(id);
                    }}
                  >
                    {copied === id ? "Copied" : <Copy />}
                  </button>
                </div>
              );
            })}
          </aside>
        )}
      </header>
      <main>
        <section>
          <div className="eyebrow">
            <i /> CLOUD SIMULATOR &nbsp; / &nbsp; 01
          </div>
          <h1>
            Cloud infrastructure
            <br />
            <em>in miniature.</em>
          </h1>
          <Cluster />
          <div className="mono text-center text-neutral-400">
            {String(s.hosts.length).padStart(2, "0")} NODES &nbsp; / &nbsp;{" "}
            {s.cpu * s.hosts.length} vCPU &nbsp; / &nbsp;{" "}
            {s.ram * s.hosts.length} GB RAM
          </div>
        </section>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!auth) return;
            B(true);
            F("");
            try {
              const { error } = await auth.signInWithPassword({
                email: email.trim(),
                password: pass,
              });
              if (error) F(error.message);
            } catch {
              F("Cannot reach Supabase.");
            } finally {
              B(false);
            }
          }}
        >
          <div className="eyebrow">NIMBUSLAB &nbsp; / &nbsp; CONSOLE</div>
          <h2>Sign in</h2>
          <p>Use your account or select a demo from Credentials.</p>
          <label>
            Email address
            <input
              type="email"
              placeholder="you@example.com"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => E(e.target.value)}
            />
          </label>
          <label>
            Password
            <div className="relative">
              <input
                required
                type={show ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Enter password"
                value={pass}
                onChange={(e) => P(e.target.value)}
              />
              <button
                className="eye"
                type="button"
                aria-label="Show or hide password"
                onClick={() => S(!show)}
              >
                {show ? <EyeOff /> : <Eye />}
              </button>
            </div>
          </label>
          {(!auth || error) && (
            <p role="alert">
              {!auth
                ? "Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to sign in."
                : error}
            </p>
          )}
          <button className="primary w-full" disabled={busy || !auth}>
            {busy ? "Connecting…" : "Sign in"} <ArrowRight />
          </button>
        </form>
      </main>
      <footer>
        <span>Fundamental Cloud Computing</span>
        <span>Cloud Hackathon 2026</span>
      </footer>
    </div>
  );
}
