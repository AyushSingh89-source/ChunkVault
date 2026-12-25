import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, bytes, refresh, Button } from "./lib";
import { Server, ShieldCheck, Layers, Activity } from "lucide-react";
const colors = ["#3872f9", "#15b792", "#fb9955", "#a077ec", "#d36494"];
export function Cluster({ page }: { page: string }) {
  const { data: d, error } = useQuery({
    queryKey: ["admin"],
    queryFn: () => api("admin"),
    refetchInterval: 5000,
  });
  const [selected, select] = useState(""),
    [chosen, choose] = useState("");
  if (!d) return <p>{error?.message || "Reading cluster…"}</p>;
  const cmd = async (action: string, p: any = {}) => {
    await api("admin", { action, ...p });
    await refresh();
  };
  const color = (n: string) =>
    colors[d.nodes.findIndex((s: any) => s.id === n) % colors.length];
  const chunks = d.chunks.filter(
    (c: any) => !selected || c.replicas.some((r: any) => r.node === selected),
  );
  const current = chunks.find((c: any) => c.id === chosen) || chunks[0];
  const healthy = (c: any) =>
    c.replicas.filter(
      (r: any) =>
        r.status === "healthy" &&
        d.nodes.some((n: any) => n.id === r.node && n.status === "active"),
    ).length;
  const paused = d.settings.some(
    (s: any) => s.key === "pause" && s.value === "true",
  );
  return (
    <>
      <div className="stats">
        {[
          [
            Server,
            d.nodes.filter((n: any) => n.status === "active").length +
              " / " +
              d.nodes.length,
            "Active nodes",
          ],
          [Layers, d.chunks.length, "Recent chunks"],
          [
            ShieldCheck,
            d.chunks.filter((c: any) => healthy(c) < d.rf).length,
            "Below target · latest 500",
          ],
          [
            Activity,
            d.jobs.filter((j: any) => !j.done).length,
            "Pending · latest 100",
          ],
        ].map(([Icon, n, title]) => (
          <article key={title}>
            <Icon />
            <strong>{n}</strong>
            {title}
          </article>
        ))}
      </div>
      {["Cluster health", "Storage nodes", "Hash ring"].includes(page) && (
        <div className="split">
          <article>
            <h2>Placement ring</h2>
            <svg
              viewBox="-132 -132 264 264"
              className="topology"
              aria-label="Virtual nodes and selected chunk"
            >
              <circle
                r="91"
                stroke="var(--line)"
                strokeWidth="12"
                fill="none"
              />
              {d.ring.map((v: any) => (
                <path
                  key={v.x}
                  d="M0 -100V-84"
                  stroke={color(v.id)}
                  opacity={!selected || selected === v.id ? 1 : 0.15}
                  strokeWidth="1.5"
                  transform={"rotate(" + 360 * v.x + ")"}
                />
              ))}
              {current && (
                <path
                  d="M-6 -118L6 -118L0 -101Z"
                  fill="currentColor"
                  transform={"rotate(" + 360 * current.x + ")"}
                />
              )}
              <text
                y="-2"
                textAnchor="middle"
                fontSize="30"
                fontWeight="bold"
                fill="currentColor"
              >
                {d.ring.length}
              </text>
              <text
                y="17"
                textAnchor="middle"
                fontSize="10"
                fill="currentColor"
              >
                virtual positions
              </text>
            </svg>
            <p>Target · {current?.target.join(" → ") || "Select a chunk"}</p>
            <p>
              Stored · {current?.replicas.map((r: any) => r.node).join(" + ")}
            </p>
          </article>
          <div>
            {d.nodes.map((n: any) => (
              <article key={n.id}>
                <div className="row">
                  <button
                    onClick={() => select(selected === n.id ? "" : n.id)}
                    style={{ color: color(n.id) }}
                  >
                    <Server />
                    {n.id}
                  </button>
                  <span>{n.status}</span>
                  <select
                    value={n.mode}
                    onChange={(e) =>
                      cmd("mode", { node: n.id, mode: e.target.value })
                    }
                  >
                    {[
                      "active",
                      "recovering",
                      "draining",
                      "removed",
                      ...(d.dev ? ["offline"] : []),
                    ].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </div>
                <progress max={n.stats.capacity} value={n.stats.used} />
                <small>
                  {bytes(n.stats.used)} of {bytes(n.stats.capacity)} ·{" "}
                  {n.stats.chunks} chunks · {n.stats.errors} errors ·{" "}
                  {bytes(n.stats.traffic)} transferred
                </small>
              </article>
            ))}
          </div>
        </div>
      )}
      {page === "Administration" ? (
        <article>
          <Button
            onClick={async () => {
              const email = prompt("Registered member email");
              if (email) {
                const space = prompt("Workspace ID");
                if (space) await cmd("member", { email, space });
              }
            }}
          >
            Add workspace member
          </Button>
          <h2>Account and workspace limits</h2>
          {[...d.users, ...d.spaces].map((u: any) => (
            <div className="row border-b" key={u.id}>
              <span>{u.email || u.name + " · " + u.id}</span>
              <button
                onClick={() => {
                  const cap = prompt("Quota in bytes", u.cap);
                  if (cap) cmd("quota", { id: u.org || u.id, cap });
                }}
              >
                {bytes(u.cap)} · Edit
              </button>
            </div>
          ))}
        </article>
      ) : (
        <>
          <article>
            <div className="row">
              <h2>Replica map {selected && "· " + selected}</h2>
              <button onClick={() => select("")}>All nodes</button>
              <Button onClick={() => cmd("scan")}>Verify replicas</Button>
            </div>
            <div className="scroll">
              {chunks.map((c: any) => (
                <div className="row" key={c.id}>
                  <button onClick={() => choose(c.id)}>
                    {current === c ? "● " : ""}
                    {c.digest.slice(0, 12)}
                  </button>
                  <span>
                    {bytes(c.bytes)} · {c.refs} refs
                  </span>
                  {c.replicas.map((r: any) => (
                    <button
                      key={r.node}
                      style={{ color: color(r.node) }}
                      onClick={() => select(r.node)}
                    >
                      {r.node} · {r.status}
                    </button>
                  ))}
                  {d.dev && c.replicas.length > 1 && (
                    <button
                      onClick={() =>
                        confirm("Corrupt your first test replica?") &&
                        cmd("corrupt", { id: c.id, node: c.replicas[0].node })
                      }
                    >
                      Simulate corruption
                    </button>
                  )}
                </div>
              ))}
              {!chunks.length && <p>Upload a file to inspect its replicas.</p>}
            </div>
          </article>
          <article>
            <div className="row">
              <h2>Recovery & migration</h2>
              <Button
                variant="outline"
                onClick={() => cmd("pause", { pause: !paused })}
              >
                {paused ? "Resume" : "Pause"} migrations
              </Button>
            </div>
            <progress
              max={d.jobs.length || 1}
              value={d.jobs.filter((j: any) => j.done).length}
            />
            <div className="scroll">
              {d.jobs.map((j: any) => (
                <p key={j.id}>
                  #{j.id} · {j.kind} ·{" "}
                  {j.done ? "Complete" : j.error || "Queued"} · {j.attempts}{" "}
                  retries
                </p>
              ))}
            </div>
          </article>
        </>
      )}
      <article>
        <h2>Event history</h2>
        <div className="scroll">
          {d.audit.map((a: any) => (
            <p key={a.id}>
              {new Date(a.created).toLocaleString()} · {a.event}{" "}
              {a.detail?.node}
            </p>
          ))}
        </div>
      </article>
    </>
  );
}
