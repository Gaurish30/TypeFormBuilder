import { useEffect, useState, CSSProperties } from "react";
import {
  ArrowLeft,
  Plus,
  Trash2,
  Eye,
  X,
  Check,
  ArrowUp,
  ArrowDown,
  GripVertical,
  Copy,
  Star,
  Link2,
} from "lucide-react";
import {
  api,
  FormDataSet as Form,
  Question,
  theme,
  types,
  kinds,
  question,
  choices,
  link,
  Kind,
} from "./model";
import { Flow } from "./Flow";
import { Results } from "./Results";

type Props = {
  initial: Form;
  results: boolean;
  unread: number;
  count: number;
  refreshInbox: () => void;
  exit: () => Promise<void>;
  notify: (s: string) => void;
};
export function Editor({
  initial,
  results,
  exit,
  notify,
  unread,
  count,
  refreshInbox,
}: Props) {
  const [f, set] = useState(initial),
    [at, select] = useState(0),
    [dirty, mark] = useState(false),
    [busy, wait] = useState(false),
    [modal, show] = useState(""),
    [view, tab] = useState(results ? "Results" : "Content");
  const qs = f.questions,
    q = qs[at];
  useEffect(() => {
    if (!dirty) return;
    const confirmLeave = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", confirmLeave);
    return () => window.removeEventListener("beforeunload", confirmLeave);
  }, [dirty]);
  const conditions = !q
    ? []
    : choices(q)
      ? q.options
      : q.kind === "Yes/No"
        ? ["Yes", "No"]
        : q.kind === "Rating"
          ? ["1", "2", "3", "4", "5"]
          : [];
  function update(p: Partial<Form>) {
    set({ ...f, ...p });
    mark(true);
  }
  function patch(p: Partial<Question>) {
    update({
      questions: qs.map((item, i) => (i === at ? { ...item, ...p } : item)),
    });
  }
  function move(from: number, to: number) {
    if (
      !Number.isInteger(from) ||
      from < 0 ||
      from >= qs.length ||
      to < 0 ||
      to >= qs.length
    )
      return;
    const sorted = [...qs];
    sorted.splice(to, 0, ...sorted.splice(from, 1));
    update({ questions: sorted });
    select(to);
  }
  async function save(published = f.published, close = false) {
    wait(true);
    try {
      if (dirty || published !== f.published) {
        const saved = await api("forms/" + f.id, "PUT", { ...f, published });
        set(saved);
        mark(false);
        notify(published ? "Published changes" : "Draft saved");
      }
      if (close) await exit();
      else if (published) show("Share form");
      else show("");
    } catch (e) {
      notify((e as Error).message);
    } finally {
      wait(false);
    }
  }
  function add(k: Kind) {
    update({ questions: [...qs, question(k)] });
    select(qs.length);
    show("");
    tab("Content");
  }
  const color = { "--accent": f.color } as CSSProperties;
  return (
    <div className="editor" style={color}>
      <header>
        <button
          aria-label="Back to workspace"
          onClick={() => {
            if (dirty) show("Leave editor?");
            else exit().catch((e) => notify(e.message));
          }}
        >
          <ArrowLeft />
        </button>
        <input
          aria-label="Form title"
          maxLength={150}
          value={f.title}
          onChange={(e) => update({ title: e.target.value })}
        />
        <nav>
          {["Content", "Design", "Results"].map((s) => (
            <button
              key={s}
              aria-label={s}
              className={view === s ? "chosen" : ""}
              onClick={() => tab(s)}
            >
              {s}
              {s === "Results" && unread > 0 && (
                <span className="unread">{unread}</span>
              )}
            </button>
          ))}
        </nav>
        <button onClick={() => show("preview")} disabled={!q}>
          <Eye />
          Preview
        </button>
        {f.published ? (
          <button onClick={() => show("Unpublish form?")}>Unpublish</button>
        ) : (
          <button disabled={!dirty} onClick={() => save()}>
            Save draft
          </button>
        )}
        <button className="black" onClick={() => save(true)}>
          {f.published ? (dirty ? "Publish changes" : "Share") : "Publish"}
        </button>
      </header>
      {view === "Results" ? (
        <Results
          id={f.id}
          unread={unread}
          count={count}
          refreshInbox={refreshInbox}
        />
      ) : (
        <div className="panels">
          <aside>
            <button className="black" onClick={() => show("Add content")}>
              <Plus />
              Add content
            </button>
            {qs.map((item, i) => {
              const Icon = types[item.kind];
              return (
                <button
                  key={item.id}
                  draggable
                  onDragStart={(e) =>
                    e.dataTransfer.setData("text/plain", String(i))
                  }
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    move(Number(e.dataTransfer.getData("text/plain")), i);
                  }}
                  className={at === i ? "active" : ""}
                  onClick={() => select(i)}
                >
                  <GripVertical />
                  <b className={"badge k" + kinds.indexOf(item.kind)}>
                    <Icon />
                    {i + 1}
                  </b>
                  <span>{item.title || item.kind}</span>
                </button>
              );
            })}
            <hr />
            <button onClick={() => tab("Design")}>
              <Check />
              Endings
            </button>
          </aside>
          <main>
            {q ? (
              <section key={q.id} style={theme(f)}>
                <div className="row prompt">
                  <small>{at + 1} →</small>
                  <textarea
                    rows={1}
                    aria-label="Question"
                    maxLength={500}
                    value={q.title}
                    onChange={(e) => patch({ title: e.target.value })}
                    placeholder="Your question here..."
                  />
                </div>
                <textarea
                  rows={1}
                  aria-label="Description"
                  maxLength={2000}
                  value={q.description}
                  onChange={(e) => patch({ description: e.target.value })}
                  placeholder="Description (optional)"
                />
                {choices(q) ? (
                  <>
                    {q.options.map((o, i) => (
                      <div key={i} className="row option">
                        <kbd>{String.fromCharCode(65 + i)}</kbd>
                        <input
                          maxLength={150}
                          value={o}
                          placeholder="Enter choice"
                          onChange={(e) =>
                            patch({
                              options: q.options.map((v, j) =>
                                j === i ? e.target.value : v,
                              ),
                            })
                          }
                        />
                        <button
                          aria-label="Remove choice"
                          onClick={() =>
                            patch({
                              options: q.options.filter((_, j) => j !== i),
                            })
                          }
                        >
                          <X />
                        </button>
                      </div>
                    ))}
                    <button
                      disabled={q.options.length >= 26}
                      onClick={() => patch({ options: [...q.options, ""] })}
                    >
                      <Plus />
                      Add choice
                    </button>
                  </>
                ) : q.kind === "Rating" ? (
                  <div className="stars row">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <Star key={i} />
                    ))}
                  </div>
                ) : q.kind === "Yes/No" ? (
                  <>
                    <div className="option">A　Yes</div>
                    <div className="option">B　No</div>
                  </>
                ) : (
                  <div className="sample">
                    {q.kind === "File upload"
                      ? "Choose file…"
                      : q.kind === "Email"
                        ? "name@example.com"
                        : q.kind === "Number"
                          ? "Enter a number..."
                          : "Type your answer here..."}
                  </div>
                )}
                <div className="fake">
                  OK <Check />
                </div>
              </section>
            ) : (
              <button onClick={() => show("Add content")}>
                + Add your first question
              </button>
            )}
          </main>
          <aside className="settings">
            <label className="row identity">
              Collect respondent details
              <input
                type="checkbox"
                checked={!!f.collect}
                onChange={(e) => update({ collect: e.target.checked })}
              />
            </label>
            <small>
              {f.collect
                ? "Full name and email are required before question 1. Preview to try it."
                : "No automatic name or email collection."}
            </small>
            <hr />
            {view === "Design" ? (
              <>
                <h3>Design</h3>
                <label>
                  Font
                  <select
                    value={f.font || "Inter"}
                    onChange={(e) => update({ font: e.target.value })}
                  >
                    {["Inter", "Georgia", "Monospace"].map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Background
                  <input
                    type="color"
                    value={f.background || "#ffffff"}
                    onChange={(e) => update({ background: e.target.value })}
                  />
                </label>
                <button
                  onClick={() =>
                    update({ background: "#191b22", color: "#a4c7ff" })
                  }
                >
                  Dark theme
                </button>
                <button
                  onClick={() =>
                    update({ background: "#ffffff", color: "#2563eb" })
                  }
                >
                  Light theme
                </button>
                <label>
                  Answer color
                  <input
                    type="color"
                    value={f.color}
                    onChange={(e) => update({ color: e.target.value })}
                  />
                </label>
                <label>
                  Thank-you screen
                  <textarea
                    maxLength={300}
                    value={f.thanks}
                    onChange={(e) => update({ thanks: e.target.value })}
                  />
                </label>
              </>
            ) : (
              q && (
                <>
                  <h3>Question</h3>
                  <select
                    aria-label="Question type"
                    value={q.kind}
                    onChange={(e) => {
                      const k = e.target.value as Kind;
                      patch({
                        kind: k,
                        when: "",
                        jump: "",
                        options: q.options.length
                          ? q.options
                          : question(k).options,
                      });
                    }}
                  >
                    {kinds.map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                  <label className="row">
                    Required
                    <input
                      type="checkbox"
                      checked={q.required}
                      onChange={(e) => patch({ required: e.target.checked })}
                    />
                  </label>
                  {(conditions.length > 0 || q.jump) && (
                    <>
                      <hr />
                      <h3>Logic</h3>
                      <label>
                        If answer is
                        <select
                          value={q.when || ""}
                          onChange={(e) =>
                            patch({
                              when: e.target.value,
                              jump: e.target.value ? "$end" : "",
                            })
                          }
                        >
                          <option value="">No condition</option>
                          {conditions.map((s, i) => (
                            <option key={i} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </label>
                      {q.when && (
                        <label>
                          Jump to
                          <select
                            value={q.jump}
                            onChange={(e) => patch({ jump: e.target.value })}
                          >
                            <option value="$end">Submit form</option>
                            {qs.slice(at + 1).map((x, i) => (
                              <option key={x.id} value={x.id}>
                                {at + i + 2}. {x.title || x.kind}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {q.jump &&
                        (!conditions.includes(q.when || "") ||
                          (q.jump !== "$end" &&
                            !qs
                              .slice(at + 1)
                              .some((x) => x.id === q.jump))) && (
                          <button
                            className="danger"
                            onClick={() => patch({ when: "", jump: "" })}
                          >
                            Clear invalid rule
                          </button>
                        )}
                    </>
                  )}
                  <hr />
                  <div className="row">
                    Move
                    <button
                      disabled={!at}
                      aria-label="Move up"
                      onClick={() => move(at, at - 1)}
                    >
                      <ArrowUp />
                    </button>
                    <button
                      disabled={at === qs.length - 1}
                      aria-label="Move down"
                      onClick={() => move(at, at + 1)}
                    >
                      <ArrowDown />
                    </button>
                  </div>
                  <button
                    onClick={() => {
                      update({
                        questions: [...qs, { ...q, id: crypto.randomUUID() }],
                      });
                      select(qs.length);
                    }}
                  >
                    <Copy />
                    Duplicate
                  </button>
                  <button
                    className="danger"
                    onClick={() => {
                      update({ questions: qs.filter((_, i) => i !== at) });
                      select(Math.max(0, at - 1));
                    }}
                  >
                    <Trash2 />
                    Delete question
                  </button>
                </>
              )
            )}
            <hr />
            <small>
              {dirty
                ? "Unsaved changes"
                : f.published
                  ? "Published"
                  : "Draft saved"}
            </small>
          </aside>
        </div>
      )}
      {modal === "preview" ? (
        <div className="preview">
          <button className="close" onClick={() => show("")}>
            <X />
            Close preview
          </button>
          <Flow form={f} preview />
        </div>
      ) : (
        modal && (
          <div className="shade">
            <div className="dialog">
              <div className="row">
                <h2>{modal}</h2>
                <button onClick={() => show("")}>
                  <X />
                </button>
              </div>
              {modal === "Add content" ? (
                <div className="picker">
                  {kinds.map((k, i) => {
                    const Icon = types[k];
                    return (
                      <button key={k} onClick={() => add(k)}>
                        <b className={"badge k" + i}>
                          <Icon />
                        </b>
                        {k}
                      </button>
                    );
                  })}
                </div>
              ) : modal === "Share form" ? (
                <>
                  <a href={link(f.id)} target="_blank" rel="noreferrer">
                    {link(f.id)}
                  </a>
                  <button
                    className="black"
                    onClick={() =>
                      navigator.clipboard
                        .writeText(link(f.id))
                        .then(() => notify("Link copied"))
                        .catch(() => notify("Select and copy the link above"))
                    }
                  >
                    <Link2 />
                    Copy link
                  </button>
                </>
              ) : modal === "Leave editor?" ? (
                <>
                  <p>You have unsaved changes.</p>
                  <button
                    onClick={() => exit().catch((e) => notify(e.message))}
                  >
                    Discard changes
                  </button>
                  <button
                    className="black"
                    onClick={() => save(f.published, true)}
                  >
                    {f.published ? "Publish changes" : "Save draft"} and leave
                  </button>
                </>
              ) : (
                <>
                  <p>
                    The public link will close. Current edits will be saved as a
                    draft.
                  </p>
                  <button className="black" onClick={() => save(false)}>
                    Unpublish
                  </button>
                </>
              )}
            </div>
          </div>
        )
      )}
      {busy && <div className="shade">Saving…</div>}
    </div>
  );
}
