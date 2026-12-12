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
  exit: () => Promise<void>;
  notify: (s: string) => void;
};
export function Editor({ initial, results, exit, notify }: Props) {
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
              className={view === s ? "chosen" : ""}
              onClick={() => tab(s)}
            >
              {s}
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
        <Results id={f.id} />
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
              <section key={q.id}>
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
                    {q.kind === "Email"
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
            {view === "Design" ? (
              <>
                <h3>Design</h3>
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
