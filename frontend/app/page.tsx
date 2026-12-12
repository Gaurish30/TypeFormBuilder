"use client";
import { useState, useEffect } from "react";
import {
  Bell,
  LogOut,
  Moon,
  Sun,
  Plus,
  Search,
  LayoutGrid,
  List,
  Ellipsis,
  Copy,
  Trash2,
  Pencil,
  Link2,
  ChartColumn,
  Folder,
  ChevronDown,
  X,
  ArrowDownWideNarrow,
  Globe,
  FileText,
} from "lucide-react";
import { api, FormDataSet as Form, link, question } from "./model";
import { Cover } from "./Cover";
import { Editor } from "./Editor";
import { Flow } from "./Flow";

export default function Page() {
  const [dark, mode] = useState(false);
  useEffect(() => mode(localStorage.getItem("appearance") === "dark"), []);
  useEffect(() => {
    document.body.classList.toggle(
      "dark",
      dark && !new URLSearchParams(location.search).has("form"),
    );
  }, [dark]);
  const [authenticated, auth] = useState(false);
  const [password, enter] = useState("");
  const [inbox, counts] = useState<{
    demo?: boolean;
    email: boolean;
    counts: Record<string, { total: number; unread: number }>;
  }>({ email: false, counts: {} });
  const [offline, disconnect] = useState(false);
  async function refreshInbox() {
    try {
      counts(await api("inbox"));
      disconnect(false);
    } catch {
      disconnect(true);
    }
  }
  useEffect(() => {
    function clear() {
      auth(false);
      list([]);
      edit(undefined);
      pick(undefined);
      show("");
      counts({ email: false, counts: {} });
    }
    window.addEventListener("signed-out", clear);
    return () => window.removeEventListener("signed-out", clear);
  }, []);
  useEffect(() => {
    if (!authenticated) return;
    refreshInbox();
    const timer = setInterval(() => {
      if (!document.hidden) refreshInbox();
    }, 5000);
    window.addEventListener("focus", refreshInbox);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refreshInbox);
    };
  }, [authenticated]);
  const [forms, list] = useState<Form[]>([]),
    [loaded, ready] = useState(false),
    [publicId, pub] = useState(""),
    [editing, edit] = useState<Form>(),
    [results, tab] = useState(false);
  const [search, find] = useState(""),
    [rows, toggle] = useState(false),
    [filter, select] = useState("All forms"),
    [sort, order] = useState("Last edited");
  const [modal, show] = useState(""),
    [target, pick] = useState<Form>(),
    [name, type] = useState(""),
    [message, notify] = useState(""),
    [busy, wait] = useState(false);
  async function refresh() {
    list(await api("forms"));
    auth(true);
  }
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("form");
    pub(id || "");
    (id
      ? api("public/" + encodeURIComponent(id)).then((f) => edit({ ...f, id }))
      : refresh()
    )
      .catch((e) => notify(e.message))
      .finally(() => ready(true));
  }, []);
  useEffect(() => {
    if (message && !publicId) {
      const t = setTimeout(() => notify(""), 3500);
      return () => clearTimeout(t);
    }
  }, [message, publicId]);
  function dialog(action: string, f?: Form) {
    show(action);
    pick(f);
    type(f?.title || "");
  }
  function open(f: Form, r = false) {
    edit(f);
    tab(r);
  }
  async function action() {
    if (busy) return;
    wait(true);
    try {
      if (modal === "Create form") {
        const f = await api("forms", "POST", {
          title: name.trim(),
          cover: forms.length % 6,
          questions: [question("Short text")],
        });
        open(f);
      } else if (target) {
        const path = "forms/" + target.id;
        if (modal === "Delete form") await api(path, "DELETE");
        else if (modal === "Duplicate")
          await api("forms", "POST", {
            ...target,
            published: false,
            title: target.title.slice(0, 143) + " (copy)",
          });
        else if (modal === "Rename")
          await api(path, "PUT", { ...target, title: name.trim() });
        else
          await api(path, "PUT", { ...target, published: !target.published });
        await refresh();
      }
      show("");
      notify("Changes saved");
    } catch (e) {
      notify((e as Error).message);
    } finally {
      wait(false);
    }
  }
  if (!loaded) return <main className="center">Loading…</main>;
  if (publicId)
    return editing ? (
      <Flow form={editing} />
    ) : (
      <main className="center">{message || "Form unavailable"}</main>
    );
  async function signIn(demo: boolean) {
    wait(true);
    try {
      await api(demo ? "demo" : "login", "POST", demo ? {} : { password });
      enter("");
      notify("");
      await refresh();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      wait(false);
    }
  }
  if (!authenticated)
    return (
      <main className="center signin">
        <form
          className="dialog"
          onSubmit={async (e) => {
            e.preventDefault();
            await signIn(false);
          }}
        >
          <strong className="brand">
            <i />
            Typeform
          </strong>
          <h2>Creator sign in</h2>
          <label>
            Workspace password
            <input
              autoFocus
              required
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => enter(e.target.value)}
            />
          </label>
          {message && message !== "Sign in to your workspace" && (
            <p role="alert">{message}</p>
          )}
          <button disabled={busy} className="black">
            {busy ? "Signing in…" : "Sign in"}
          </button>
          <hr />
          <button
            type="button"
            className="tryDemo"
            disabled={busy}
            onClick={() => signIn(true)}
          >
            Try Demo
          </button>
          <p className="demoCopy">
            No password needed. Explore sample forms in your own temporary
            workspace. Use fictional data only.
          </p>
        </form>
      </main>
    );
  const unread = (f: Form) => inbox.counts[f.id]?.unread || 0;
  const pending = forms.filter((f) => unread(f) > 0);
  const total = pending.reduce((sum, f) => sum + unread(f), 0);
  const visible = forms
    .map((f) => ({ ...f, count: inbox.counts[f.id]?.total ?? f.count }))
    .filter(
      (f) =>
        (filter === "All forms" || (filter === "Published") === f.published) &&
        f.title.toLowerCase().includes(search.toLowerCase()),
    )
    .sort((a, b) =>
      sort === "Name"
        ? a.title.localeCompare(b.title)
        : sort === "Responses"
          ? b.count - a.count
          : 0,
    );
  const naming = modal === "Rename" || modal === "Create form";
  return (
    <>
      {editing ? (
        <Editor
          initial={editing}
          unread={unread(editing)}
          count={inbox.counts[editing.id]?.total || 0}
          refreshInbox={refreshInbox}
          results={results}
          notify={notify}
          exit={async () => {
            await refresh();
            edit(undefined);
          }}
        />
      ) : (
        <div
          className="workspace"
          onClick={(e) => {
            document.querySelectorAll("details[open]").forEach((d) => {
              if (!d.contains(e.target as Node)) d.removeAttribute("open");
            });
          }}
        >
          <header>
            <strong className="brand">
              <i />
              Typeform
            </strong>
            <span className="spacer" />
            <span>{inbox.demo ? "Demo mode" : "My organization"}</span>
            <button
              aria-label={dark ? "Light mode" : "Dark mode"}
              onClick={() => {
                localStorage.setItem("appearance", dark ? "light" : "dark");
                mode(!dark);
              }}
            >
              {dark ? <Sun /> : <Moon />}
            </button>
            <details className="inbox">
              <summary aria-label="Notifications">
                <Bell />
                {total > 0 && <span className="unread">{total}</span>}
              </summary>
              <div className="menu">
                <h3>Notifications</h3>
                {offline ? (
                  <p>Reconnecting…</p>
                ) : pending.length === 0 ? (
                  <p>You’re all caught up.</p>
                ) : (
                  pending.map((f) => (
                    <button key={f.id} onClick={() => open(f, true)}>
                      {f.title}
                      <span className="unread">{unread(f)} new</span>
                    </button>
                  ))
                )}
                <small>
                  {inbox.email
                    ? "Email alerts configured"
                    : "Email alerts not configured"}
                </small>
              </div>
            </details>
            <button
              aria-label="Sign out"
              title="Sign out"
              onClick={async () => {
                try {
                  await api("logout", "POST");
                  location.reload();
                } catch {
                  notify("Sign out failed. Please retry.");
                }
              }}
            >
              <LogOut />
            </button>
          </header>
          <aside>
            <div className="row sideTitle">Workspaces</div>
            <div className="row active">
              <Folder /> My workspace <small>{forms.length}</small>
            </div>
            <hr />
            {["All forms", "Published", "Drafts"].map((s, i) => (
              <button
                key={s}
                className={filter === s ? "current" : ""}
                onClick={() => select(s)}
              >
                {
                  [
                    <LayoutGrid key="a" />,
                    <Globe key="b" />,
                    <FileText key="c" />,
                  ][i]
                }
                {s}
              </button>
            ))}
          </aside>
          <main>
            <div className="row">
              <h1>{inbox.demo ? "Demo workspace" : "My workspace"}</h1>
              <button className="black" onClick={() => dialog("Create form")}>
                <Plus />
                Create form
              </button>
            </div>
            {inbox.demo && (
              <p className="demoBanner">
                Your demo and shared links expire after one hour, sign-out or a
                server restart. Use sample data only. Email alerts are off.
              </p>
            )}
            <div className="row tools">
              <label className="row">
                <Search />
                <input
                  placeholder="Search forms"
                  value={search}
                  onChange={(e) => find(e.target.value)}
                />
              </label>
              <span className="spacer" />
              <label className="row sort">
                <ArrowDownWideNarrow />
                {sort}
                <ChevronDown />
                <select
                  aria-label="Sort forms"
                  onChange={(e) => order(e.target.value)}
                >
                  <option>Last edited</option>
                  <option>Name</option>
                  <option>Responses</option>
                </select>
              </label>
              <div className="row switch">
                <button
                  aria-label="Grid"
                  className={!rows ? "active" : ""}
                  onClick={() => toggle(false)}
                >
                  <LayoutGrid />
                </button>
                <button
                  aria-label="List"
                  className={rows ? "active" : ""}
                  onClick={() => toggle(true)}
                >
                  <List />
                </button>
              </div>
            </div>
            <div className={rows ? "rows" : "grid"}>
              {visible.map((f) => (
                <article key={f.id}>
                  <button className="card" onClick={() => open(f)}>
                    <Cover n={f.cover} />
                    <strong>{f.title}</strong>
                  </button>
                  <div className="row meta">
                    {unread(f) > 0 && (
                      <button className="unread" onClick={() => open(f, true)}>
                        {unread(f)} new
                      </button>
                    )}
                    <span className={f.published ? "published" : ""}>
                      {f.published ? "Published" : "Draft"}
                    </span>
                    <button onClick={() => open(f, true)}>
                      {f.count} response{f.count === 1 ? "" : "s"}
                    </button>
                    <details>
                      <summary aria-label={"Manage " + f.title}>
                        <Ellipsis />
                      </summary>
                      <div
                        className="menu"
                        onClick={(e) =>
                          e.currentTarget
                            .closest("details")
                            ?.removeAttribute("open")
                        }
                      >
                        <button onClick={() => open(f, true)}>
                          <ChartColumn />
                          Results
                        </button>
                        <button onClick={() => dialog("Rename", f)}>
                          <Pencil />
                          Rename
                        </button>
                        <button onClick={() => dialog("Duplicate", f)}>
                          <Copy />
                          Duplicate
                        </button>
                        {f.published && (
                          <button
                            onClick={() =>
                              navigator.clipboard
                                .writeText(link(f.id))
                                .then(() => notify("Link copied"))
                                .catch(() => notify(link(f.id)))
                            }
                          >
                            <Link2 />
                            Copy link
                          </button>
                        )}
                        <button
                          onClick={() =>
                            dialog(f.published ? "Unpublish" : "Publish", f)
                          }
                        >
                          <Globe />
                          {f.published ? "Unpublish" : "Publish"}
                        </button>
                        <button
                          className="danger"
                          onClick={() => dialog("Delete form", f)}
                        >
                          <Trash2 />
                          Delete
                        </button>
                      </div>
                    </details>
                  </div>
                </article>
              ))}
            </div>
            {!visible.length && <p>No forms found.</p>}
          </main>
        </div>
      )}
      {modal && (
        <div className="shade">
          <form
            className="dialog"
            onSubmit={(e) => {
              e.preventDefault();
              action();
            }}
          >
            <div className="row">
              <h2>{modal}</h2>
              <button type="button" onClick={() => show("")}>
                <X />
              </button>
            </div>
            {naming ? (
              <label>
                Form name
                <input
                  required
                  autoFocus
                  maxLength={150}
                  value={name}
                  onChange={(e) => type(e.target.value)}
                  placeholder="Untitled form"
                />
              </label>
            ) : (
              <p>
                {modal} “{target?.title}”?{" "}
                {modal === "Delete form" &&
                  "All responses will also be permanently deleted."}
              </p>
            )}
            <button
              disabled={busy || (naming && !name.trim())}
              className="black"
            >
              {modal}
            </button>
          </form>
        </div>
      )}
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
    </>
  );
}
