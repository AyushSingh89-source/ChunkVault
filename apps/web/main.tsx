import React, { useState as state, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, useNavigate, useLocation } from "react-router-dom";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  HardDrive,
  Boxes,
  LayoutDashboard,
  Folder,
  Users,
  Clock,
  Star,
  Trash2,
  CloudUpload,
  ChartPie,
  Network,
  Server,
  Layers,
  Orbit,
  Activity,
  Settings,
  Shield,
  Search,
  Moon,
  Sun,
  Menu,
  Plus,
  Grid2X2,
  List,
  Download,
  FolderPlus,
  FileText,
  Image,
  Film,
  Archive,
  ArrowRight,
  ChevronRight,
  X,
  LogOut,
  History,
  FileAudio,
} from "lucide-react";
const StorageChart = React.lazy(() => import("./StorageChart"));
import { api, qc, upload, notify, refresh, Button, bytes, save } from "./lib";
import { Cluster } from "./cluster";
import "./style.css";
const pages = [
  "Dashboard",
  "My files",
  "Shared",
  "Recent",
  "Favorites",
  "Trash",
  "Uploads",
  "Analytics",
  "Settings",
  "Cluster health",
  "Storage nodes",
  "Replication",
  "Hash ring",
  "Recovery",
  "Administration",
];
const icons = [
  LayoutDashboard,
  Folder,
  Users,
  Clock,
  Star,
  Trash2,
  CloudUpload,
  ChartPie,
  Settings,
  Network,
  Server,
  Layers,
  Orbit,
  Activity,
  Shield,
];
const logo = (
  <div className="logo">
    <span>
      <Boxes />
    </span>
    ChunkVault
  </div>
);
function Auth({ path }: { path: string }) {
  const nav = useNavigate(),
    pub = path === "public",
    home = path === "";
  const title =
    (
      {
        login: "Welcome back",
        register: "Create your vault",
        forgot: "Reset password",
        reset: "Choose a password",
        public: "Shared file",
      } as any
    )[path] || "Welcome back";
  return (
    <div className="landing">
      <header>
        {logo}
        <button onClick={() => nav("/login")}>
          Sign in <ArrowRight />
        </button>
      </header>
      <div className="hero">
        <section>
          <div className="eyebrow">DISTRIBUTED FILE STORAGE</div>
          <h1>
            One vault.
            <br />
            <em>Many copies.</em>
          </h1>
          <p>
            Keep files organized, restore older versions and see where every
            chunk lives.
          </p>
          {home && (
            <Button onClick={() => nav("/register")}>
              Create a vault <ArrowRight />
            </Button>
          )}
        </section>
        {home ? (
          <div className="art">
            {[0, 1, 2].map((i) => (
              <div key={i} className="slab">
                <Boxes />
              </div>
            ))}
          </div>
        ) : (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const b: any = Object.fromEntries(new FormData(e.currentTarget));
              if (pub)
                return shared({ token: location.hash.slice(1), ...b }, true);
              await api(
                ["register", "forgot", "reset"].includes(path) ? path : "login",
                b,
              );
              if (path === "forgot") {
                notify("Check your inbox for a reset code");
                nav("/reset");
                return;
              }
              if (path === "reset") {
                nav("/login");
                return;
              }
              await refresh();
              nav("/dashboard");
            }}
          >
            <h2>{title}</h2>
            {path === "reset" ? (
              <input name="token" placeholder="Reset code" required />
            ) : (
              !pub && (
                <input
                  type="email"
                  name="email"
                  placeholder="Email address"
                  required
                />
              )
            )}
            {path !== "forgot" && (
              <input
                name="password"
                type="password"
                placeholder={
                  pub
                    ? "Link password, if required"
                    : "Password · 10+ characters"
                }
                required={!pub}
                minLength={pub ? 0 : 10}
              />
            )}
            <Button>
              {pub ? "Open file" : "Continue"} <ArrowRight />
            </Button>
            {!pub && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    nav(path === "register" ? "/login" : "/register")
                  }
                >
                  {path === "register"
                    ? "Already registered? Sign in"
                    : "Create account"}
                </button>
                <button type="button" onClick={() => nav("/forgot")}>
                  Forgot password?
                </button>
              </>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
function kind(n: string) {
  return /\.(png|jpg|jpeg|gif|webp)$/i.test(n)
    ? "Image"
    : /\.(mp4|webm)$/i.test(n)
      ? "Video"
      : /\.(zip|gz|7z|tar)$/i.test(n)
        ? "Archive"
        : /\.(wav|mp3)$/i.test(n)
          ? "Audio"
          : "Document";
}
async function show(res: Response, n: string) {
  const ext = n.split(".").pop()!.toLowerCase();
  const mime: Record<string, string> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    mp4: "video/mp4",
    webm: "video/webm",
    mp3: "audio/mpeg",
    wav: "audio/wav",
  };
  if (Number(res.headers.get("content-length")) > 33554432) {
    await res.body?.cancel();
    throw Error("Preview is limited to 32 MiB");
  }
  const blob = await res.blob();
  const dialog = document.createElement("dialog"),
    close = document.createElement("button");
  close.textContent = "Close preview";
  close.onclick = () => dialog.close();
  const url = URL.createObjectURL(
    blob.slice(0, blob.size, mime[ext] || "text/plain"),
  );
  const el = document.createElement(
    mime[ext]
      ? kind(n) === "Image"
        ? "img"
        : kind(n) === "Audio"
          ? "audio"
          : "video"
      : "pre",
  );
  if (mime[ext]) {
    el.setAttribute("src", url);
    el.setAttribute("controls", "");
  } else
    el.textContent = /\.(txt|md|csv|json|log)$/i.test(n)
      ? await blob.slice(0, 100000).text()
      : "Preview unavailable for this format.";
  dialog.append(close, el);
  document.body.append(dialog);
  dialog.onclose = () => {
    URL.revokeObjectURL(url);
    dialog.remove();
  };
  dialog.showModal();
}
async function shared(b: any, pub = false) {
  const res = await api(pub ? "public" : "shared", b),
    n = decodeURIComponent(
      res.headers.get("Content-Disposition").split("''")[1],
    );
  if (res.headers.get("X-Permission") === "read") await show(res, n);
  else save(await res.blob(), n);
}
function Vault({ user: u, page }: { user: any; page: string }) {
  const nav = useNavigate(),
    [space, spaceSet] = state(u.spaces[0].id),
    [parent, folder] = state<string | null>(null),
    [query, search] = state(""),
    [type, filter] = state("All"),
    [sort, order] = state("Newest"),
    [grid, view] = state(false),
    [drawer, menu] = state(false),
    [detail, open] = state<any>(),
    [modal, popup] = state(""),
    [link, setLink] = state(""),
    [jobs, setJobs] = state<any>({}),
    input = useRef<HTMLInputElement>(null);
  const all =
    useQuery({
      queryKey: ["files", space],
      queryFn: async () => {
        const out: any[] = [];
        for (;;) {
          const batch = await api(
            "files?space=" + space + "&offset=" + out.length,
          );
          out.push(...batch);
          if (batch.length < 500) return out;
        }
      },
    }).data || [];
  const shares =
    useQuery({ queryKey: ["shares"], queryFn: () => api("shares") }).data || [];
  const pending =
    useQuery({ queryKey: ["uploads"], queryFn: () => api("uploads") }).data ||
    [];
  const versions =
    useQuery({
      queryKey: ["versions", detail?.id],
      queryFn: () => api("versions/" + detail.id),
      enabled: !!detail && !detail.folder,
    }).data || [];
  const go = (p: string) => {
    menu(false);
    folder(null);
    search("");
    filter("All");
    open(null);
    nav("/" + p.toLowerCase().replaceAll(" ", "-"));
  };
  const [night, theme] = state(localStorage.theme === "dark");
  const dark = () => {
    localStorage.theme = document.documentElement.classList.toggle("dark")
      ? "dark"
      : "light";
    theme(!night);
  };
  const data = u.usage,
    percent = (100 * data.logical) / data.cap;
  const path = (id: string | null) => {
    const list: any[] = [];
    while (id && list.length <= all.length) {
      const e = all.find((x) => x.id === id);
      if (!e) break;
      list.unshift(e);
      id = e.parent;
    }
    return list;
  };
  const items = all
    .filter(
      (e) =>
        (page === "Trash"
          ? !!e.deleted
          : !e.deleted && !path(e.parent).some((x) => x.deleted)) &&
        (page === "Favorites"
          ? e.favorite
          : page === "Recent"
            ? e.recent
            : page === "Trash" || query || e.parent === parent) &&
        e.name.toLowerCase().includes(query.toLowerCase()) &&
        (type === "All" || type === (e.folder ? "Folder" : kind(e.name))),
    )
    .sort((a, b) =>
      sort === "Name"
        ? a.name.localeCompare(b.name)
        : sort === "Size"
          ? b.bytes - a.bytes
          : page === "Recent"
            ? b.recent.localeCompare(a.recent)
            : Number(b.folder) - Number(a.folder),
    );
  const act = async (action: string, extra = {}, e = detail) => {
    await api("files/" + e.id, { action, ...extra });
    open(null);
    await refresh();
  };
  const start = async (file: File, session?: any, target?: string) => {
    const up = session
      ? await api("uploads/" + session.id)
      : await api("uploads", {
          space,
          parent,
          name: file.name,
          bytes: file.size,
          file: target,
        });
    const controller = new AbortController();
    const update = (n: number, msg: string) =>
      setJobs((j: any) => ({
        ...j,
        [up.id]: { file, controller, n, msg, up },
      }));
    update(0, "Starting");
    try {
      await upload(file, up, controller.signal, update);
      notify(file.name + " saved");
    } catch (e) {
      update(0, controller.signal.aborted ? "Paused" : (e as Error).message);
    } finally {
      await refresh();
    }
  };
  async function add(files: FileList | null) {
    if (!files) return;
    for (const f of Array.from(files)) await start(f);
  }
  const running: any[] = Object.values(jobs).filter((j: any) => j.n < 100);
  const panel = (j: any) => (
    <div key={j.up.id}>
      <div className="row">
        <b>{j.file.name}</b>
        <small>{j.msg}</small>
        {j.n < 96 &&
          (j.controller.signal.aborted ||
          (!j.msg.startsWith("Chunk") && j.msg !== "Starting") ? (
            <button onClick={() => start(j.file, j.up)}>Resume</button>
          ) : (
            <button onClick={() => j.controller.abort()}>Pause</button>
          ))}
        {j.n < 96 && (
          <button
            onClick={async () => {
              j.controller.abort();
              await api("uploads/" + j.up.id, undefined, "DELETE");
              setJobs((p: any) => {
                const copy = { ...p };
                delete copy[j.up.id];
                return copy;
              });
              await refresh();
            }}
          >
            Cancel
          </button>
        )}
      </div>
      <progress max={100} value={j.n} />
    </div>
  );
  const usage = (
    <>
      <div className="row">
        <HardDrive />
        Storage <b>{percent.toFixed(1)}%</b>
      </div>
      <progress value={Number(data.logical)} max={Number(data.cap) || 1} />
      <small>
        {bytes(data.logical)} of {bytes(data.cap)}
      </small>
    </>
  );
  const chart = ["logical", "physical", "replicated", "reserved"].map(
    (key) => ({ key, MiB: +(data[key] / 1048576).toFixed(3) }),
  );
  return (
    <div className="shell">
      <aside className={drawer ? "visible" : ""}>
        {logo}
        <nav>
          {pages.slice(0, u.admin ? 15 : 9).map((p, i) => {
            const Icon = icons[i];
            return (
              <React.Fragment key={p}>
                {[0, 6, 9].includes(i) && (
                  <small>
                    {i === 0
                      ? "Workspace"
                      : i === 6
                        ? "Manage"
                        : "Infrastructure"}
                  </small>
                )}
                <button
                  className={p === page ? "active" : ""}
                  onClick={() => go(p)}
                >
                  <Icon />
                  {p}
                  {i === 6 && running.length > 0 && " · " + running.length}
                </button>
              </React.Fragment>
            );
          })}
        </nav>
        <div className="meter">{usage}</div>
      </aside>
      <main>
        <header>
          <button className="mobile" onClick={() => menu(!drawer)}>
            <Menu />
          </button>
          <label className="search">
            <Search />
            <input
              aria-label="Search"
              placeholder="Search files and folders"
              value={query}
              onChange={(e) => {
                if (!["My files", "Dashboard"].includes(page)) nav("/my-files");
                search(e.target.value);
              }}
            />
          </label>
          <select
            aria-label="Workspace"
            value={space}
            onChange={(e) => {
              spaceSet(e.target.value);
              go("My files");
            }}
          >
            {u.spaces.map((s: any) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button title="Switch theme" onClick={dark}>
            {night ? <Sun /> : <Moon />}
          </button>
          <button className="avatar" onClick={() => go("Settings")}>
            {u.email.slice(0, 2).toUpperCase()}
          </button>
        </header>
        <section
          className="body"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            add(e.dataTransfer.files);
          }}
        >
          <div className="row heading">
            <h1>{page}</h1>
            <div className="actions">
              <Button variant="outline" onClick={() => popup("New folder")}>
                <FolderPlus />
                New folder
              </Button>
              <Button onClick={() => input.current?.click()}>
                <CloudUpload />
                Upload
              </Button>
              <input
                ref={input}
                hidden
                multiple
                type="file"
                onChange={(e) => {
                  add(e.target.files);
                  e.target.value = "";
                }}
              />
            </div>
          </div>
          {pages.indexOf(page) >= 9 ? (
            <Cluster page={page} />
          ) : page === "Settings" ? (
            <article>
              <h2>{u.email}</h2>
              <p>{u.admin ? "Administrator" : "Member"}</p>
              <div className="row">
                <Button onClick={() => popup("New workspace")}>
                  <Plus />
                  New workspace
                </Button>
                <label>
                  Parallel transfers{" "}
                  <input
                    type="number"
                    min="1"
                    max="5"
                    defaultValue={localStorage.parallel || 3}
                    onChange={(e) => (localStorage.parallel = e.target.value)}
                  />
                </label>
                {["logout", "signout-all"].map((p) => (
                  <button
                    key={p}
                    onClick={async () => {
                      await api(p, {});
                      location.assign("/login");
                    }}
                  >
                    <LogOut />
                    {p === "logout" ? "Sign out" : "End all sessions"}
                  </button>
                ))}
              </div>
            </article>
          ) : page === "Analytics" ? (
            <article>
              {usage}
              <h2>Storage footprint</h2>
              <p>
                {bytes(data.logical - data.physical)} saved through
                deduplication
              </p>
              <React.Suspense fallback={<p>Loading chart…</p>}>
                <StorageChart chart={chart} />
              </React.Suspense>
            </article>
          ) : page === "Shared" ? (
            <article>
              <h2>Shared links and invitations</h2>
              {!shares.length && (
                <p>Select a file and choose Share to invite someone.</p>
              )}
              {shares.map((s: any) => (
                <div key={s.id} className="row">
                  <b>{s.name}</b>
                  {s.permission} · {s.remaining ?? "Unlimited"} uses ·{" "}
                  {s.expires
                    ? new Date(s.expires).toLocaleDateString()
                    : "No expiry"}
                  {s.owned ? (
                    <button
                      onClick={async () => {
                        await api("shares/" + s.id, undefined, "DELETE");
                        await refresh();
                      }}
                    >
                      Revoke
                    </button>
                  ) : (
                    <button
                      onClick={() =>
                        shared({
                          id: s.id,
                          password: s.protected ? prompt("Password") : "",
                        })
                      }
                    >
                      Open
                    </button>
                  )}
                </div>
              ))}
            </article>
          ) : page === "Uploads" ? (
            <article>
              <h2>Transfer queue</h2>
              {!pending.length && !Object.keys(jobs).length && (
                <p>No pending uploads.</p>
              )}
              {Object.values(jobs).map(panel)}
              {pending
                .filter((p: any) => !jobs[p.id])
                .map((p: any) => (
                  <div className="row" key={p.id}>
                    <b>{p.name}</b>
                    <label>
                      Resume with original file
                      <input
                        type="file"
                        onChange={(e) =>
                          e.target.files?.[0] && start(e.target.files[0], p)
                        }
                      />
                    </label>
                    <button
                      onClick={async () => {
                        await api("uploads/" + p.id, undefined, "DELETE");
                        await refresh();
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                ))}
            </article>
          ) : (
            <>
              {page === "Dashboard" && (
                <div className="banner">
                  <div>
                    <small>WORKSPACE OVERVIEW</small>
                    <h2>
                      {bytes(data.logical)} <span>stored</span>
                    </h2>
                    <p>
                      {all.filter((e) => !e.folder && !e.deleted).length} files
                      · {bytes(data.logical - data.physical)} saved by
                      deduplication
                    </p>
                    <button onClick={() => go("Analytics")}>
                      Storage analytics <ArrowRight />
                    </button>
                  </div>
                  <div className="stack">
                    <i />
                    <i />
                    <i />
                    <Boxes />
                  </div>
                </div>
              )}
              <div className="row tools">
                <div className="actions">
                  <button onClick={() => folder(null)}>
                    {page === "Dashboard" ? "My files" : page}
                  </button>
                  {path(parent).map((x) => (
                    <button key={x.id} onClick={() => folder(x.id)}>
                      <ChevronRight />
                      {x.name}
                    </button>
                  ))}
                </div>
                <div className="actions">
                  <select
                    aria-label="File type"
                    value={type}
                    onChange={(e) => filter(e.target.value)}
                  >
                    {[
                      "All",
                      "Folder",
                      "Document",
                      "Image",
                      "Video",
                      "Audio",
                      "Archive",
                    ].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Sort"
                    value={sort}
                    onChange={(e) => order(e.target.value)}
                  >
                    {["Newest", "Name", "Size"].map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                  <button title="Change view" onClick={() => view(!grid)}>
                    {grid ? <List /> : <Grid2X2 />}
                  </button>
                </div>
              </div>
              <div className={grid ? "gridfiles" : "files"}>
                {!grid && items.length > 0 && (
                  <div className="entry labels">
                    <span>Name</span>
                    <span>Size</span>
                    <span>Created</span>
                  </div>
                )}
                {items.map((e) => {
                  const Icon = e.folder
                    ? Folder
                    : (
                        {
                          Image,
                          Video: Film,
                          Audio: FileAudio,
                          Archive,
                          Document: FileText,
                        } as any
                      )[kind(e.name)];
                  return (
                    <div key={e.id} className="entry">
                      <button
                        onClick={() => {
                          if (e.folder && !e.deleted) {
                            go("My files");
                            folder(e.id);
                          } else open(e);
                        }}
                      >
                        <Icon className={e.folder ? "folder" : kind(e.name)} />
                        <b>{e.name}</b>
                      </button>
                      <span>{e.folder ? "—" : bytes(e.bytes)}</span>
                      <span>{new Date(e.created).toLocaleDateString()}</span>
                      <div className="actions">
                        <button
                          title="Favorite"
                          onClick={() => act("favorite", {}, e)}
                        >
                          <Star fill={e.favorite ? "#ffbc33" : "none"} />
                        </button>
                        <button
                          aria-label={"Manage " + e.name}
                          onClick={() => open(e)}
                        >
                          •••
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
              {!items.length && (
                <div className="empty">
                  <CloudUpload />
                  <h2>{query ? "No matching files" : "Nothing here yet"}</h2>
                  <p>Drop files here or choose Upload.</p>
                </div>
              )}
            </>
          )}
        </section>
      </main>
      {running.length > 0 && page !== "Uploads" && (
        <article className="queue">{running.map(panel)}</article>
      )}
      {(detail || modal) && (
        <div
          className="veil"
          onClick={() => {
            open(null);
            popup("");
          }}
        >
          <article className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="row">
              <h2>{modal || detail?.name}</h2>
              <button
                onClick={() => {
                  open(null);
                  popup("");
                }}
              >
                <X />
              </button>
            </div>
            {modal ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const b = Object.fromEntries(new FormData(e.currentTarget));
                  if (modal === "Share") {
                    const res = await api("shares", { file: detail.id, ...b });
                    if (res.token) {
                      setLink(location.origin + "/public#" + res.token);
                      await refresh();
                      return;
                    }
                    notify("Invitation created");
                  } else if (modal === "New workspace") await api("spaces", b);
                  else if (modal === "New folder")
                    await api("folders", { ...b, parent, space });
                  else
                    await act(modal.toLowerCase(), {
                      ...b,
                      parent: b.parent || null,
                    });
                  popup("");
                  open(null);
                  await refresh();
                }}
              >
                {modal === "Share" ? (
                  <>
                    <input
                      name="email"
                      type="email"
                      placeholder="Recipient email or blank for public link"
                    />
                    <input
                      type="password"
                      name="password"
                      placeholder="Optional password · 6+ characters"
                      minLength={6}
                    />
                    <label>
                      Expiration
                      <input name="expires" type="datetime-local" />
                    </label>
                    <input
                      name="remaining"
                      type="number"
                      min="1"
                      placeholder="Download limit"
                    />
                    <select name="permission">
                      <option value="download">Download</option>
                      <option value="read">Read only</option>
                    </select>
                    {link && (
                      <>
                        <input value={link} readOnly />
                        <button
                          type="button"
                          onClick={() => navigator.clipboard.writeText(link)}
                        >
                          Copy link
                        </button>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    {modal !== "Move" && (
                      <input
                        required
                        name="name"
                        placeholder="Name"
                        defaultValue={
                          modal === "Copy"
                            ? "Copy of " + detail.name
                            : detail?.name
                        }
                      />
                    )}
                    {["Copy", "Move"].includes(modal) && (
                      <select name="parent">
                        <option value="">My files</option>
                        {all
                          .filter(
                            (e) => e.folder && !e.deleted && e.id !== detail.id,
                          )
                          .map((e) => (
                            <option key={e.id} value={e.id}>
                              {path(e.id)
                                .map((x) => x.name)
                                .join("/")}
                            </option>
                          ))}
                      </select>
                    )}
                  </>
                )}
                <Button>{modal}</Button>
              </form>
            ) : detail.deleted ? (
              <>
                <button onClick={() => act("restore")}>Restore</button>
                <button
                  onClick={() => confirm("Delete permanently?") && act("purge")}
                >
                  Delete permanently
                </button>
              </>
            ) : (
              <>
                <div className="actions">
                  {!detail.folder && (
                    <>
                      <Button
                        onClick={async () =>
                          show(
                            await api("download/" + detail.id + "?preview=1"),
                            detail.name,
                          )
                        }
                      >
                        Preview
                      </Button>
                      <a href={"/api/download/" + detail.id}>
                        <Download />
                        Download
                      </a>
                    </>
                  )}
                  {(detail.folder
                    ? ["Rename", "Move"]
                    : ["Share", "Rename", "Move", "Copy"]
                  ).map((x) => (
                    <button
                      key={x}
                      onClick={() => {
                        setLink("");
                        popup(x);
                      }}
                    >
                      {x}
                    </button>
                  ))}
                  <button onClick={() => act("trash")}>Move to trash</button>
                </div>
                {!detail.folder && (
                  <>
                    <h3>
                      <History /> Version history
                    </h3>
                    <label>
                      Upload new version
                      <input
                        type="file"
                        onChange={(e) => {
                          if (e.target.files?.[0])
                            start(e.target.files[0], undefined, detail.id);
                          open(null);
                        }}
                      />
                    </label>
                    {versions.map((v: any) => (
                      <div className="row" key={v.id}>
                        <small>
                          {new Date(v.created).toLocaleString()} ·{" "}
                          {bytes(v.bytes)}
                        </small>
                        <a
                          href={
                            "/api/download/" + detail.id + "?version=" + v.id
                          }
                        >
                          <Download />
                        </a>
                        {v.id === detail.current_version ? (
                          "Current"
                        ) : (
                          <>
                            <button
                              onClick={() => act("version", { version: v.id })}
                            >
                              Restore
                            </button>
                            <button
                              onClick={() => act("drop", { version: v.id })}
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    ))}
                  </>
                )}
              </>
            )}
          </article>
        </div>
      )}
    </div>
  );
}
function Root() {
  const [msg, set] = state(""),
    path = useLocation().pathname.slice(1);
  const { data: user, isLoading } = useQuery({
    queryKey: ["me"],
    queryFn: () => api("me"),
    enabled: path !== "public",
  });
  useEffect(() => {
    let t: any;
    const listen = (e: any) => {
      e.preventDefault();
      set(e.detail || e.reason?.message || "Request failed");
      clearTimeout(t);
      t = setTimeout(() => set(""), 4500);
    };
    window.addEventListener("notice", listen);
    window.addEventListener("unhandledrejection", listen);
    return () => {
      window.removeEventListener("notice", listen);
      window.removeEventListener("unhandledrejection", listen);
    };
  }, []);
  useEffect(() => {
    if (!user) return;
    const es = new EventSource("/api/events");
    let prev = "";
    es.onmessage = (e) => {
      if (e.data !== prev) {
        prev = e.data;
        void qc.invalidateQueries({ queryKey: ["files"] });
      }
    };
    const timer = setInterval(
      () => api("refresh", {}).catch(() => location.reload()),
      720000,
    );
    return () => {
      es.close();
      clearInterval(timer);
    };
  }, [user?.id]);
  const page =
    pages.find((p) => p.toLowerCase().replaceAll(" ", "-") === path) ||
    "Dashboard";
  return (
    <>
      {msg && (
        <div className="toast" role="status">
          {msg}
        </div>
      )}
      {isLoading ? (
        logo
      ) : !user || path === "public" ? (
        <Auth path={path} />
      ) : (
        <Vault user={user} page={page} />
      )}
    </>
  );
}
document.documentElement.classList.toggle(
  "dark",
  localStorage.theme === "dark",
);
createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <QueryClientProvider client={qc}>
      <Root />
    </QueryClientProvider>
  </BrowserRouter>,
);
