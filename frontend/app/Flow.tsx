import { useState, useEffect, CSSProperties } from "react";
import { ArrowRight, Check, ChevronDown, ChevronUp, Star } from "lucide-react";
import { FormDataSet, Answers, api, validate } from "./model";

export function Flow({
  form,
  preview = false,
}: {
  form: FormDataSet;
  preview?: boolean;
}) {
  const [index, go] = useState(0),
    [answers, set] = useState<Answers>({}),
    [error, warn] = useState(""),
    [busy, wait] = useState(false),
    [back, direction] = useState(false);
  const qs = form.questions,
    q = qs[index],
    last = index === qs.length - 1,
    v = answers[q?.id] ?? "";
  const options =
    q?.kind === "Yes/No"
      ? ["Yes", "No"]
      : q?.kind === "Multiple choice"
        ? q.options
        : q?.kind === "Rating"
          ? ["1", "2", "3", "4", "5"]
          : [];
  useEffect(() => {
    document.querySelector(".flow")?.scrollTo(0, 0);
  }, [index]);
  function change(value: string) {
    set({ ...answers, [q.id]: value });
    warn("");
  }
  function move(i: number) {
    warn("");
    direction(i < index);
    go(i);
  }
  async function next() {
    if (busy || !q) return;
    const message = validate(q, v);
    if (message) return warn(message);
    if (last && !preview) {
      wait(true);
      try {
        await api("public/" + form.id, "POST", {
          answers,
          version: form.version,
        });
      } catch (e) {
        warn((e as Error).message);
        return;
      } finally {
        wait(false);
      }
    }
    move(index + 1);
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (!q || busy || e.isComposing || e.metaKey || e.ctrlKey || e.altKey)
        return;
      const el = e.target as HTMLElement;
      if (el.tagName === "SELECT" && e.key !== "Enter") return;
      if (el.tagName === "TEXTAREA" && ["ArrowUp", "ArrowDown"].includes(e.key))
        return;
      if (e.key === "Enter" && el.tagName === "BUTTON") return;
      if ((e.key === "Enter" && !e.shiftKey) || e.key === "ArrowDown") {
        e.preventDefault();
        next();
      } else if (e.key === "ArrowUp" && index) {
        e.preventDefault();
        move(index - 1);
      } else if (e.key.length === 1 && options.length) {
        const n =
          q.kind === "Rating"
            ? Number(e.key) - 1
            : e.key.toUpperCase().charCodeAt(0) - 65;
        if (options[n]) change(options[n]);
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  return (
    <div className="flow" style={{ "--accent": form.color } as CSSProperties}>
      <div className="progress">
        <div style={{ width: (index / (qs.length || 1)) * 100 + "%" }} />
      </div>
      {q ? (
        <section key={q.id} className={back ? "reverse" : ""}>
          <h2>
            <small>
              {index + 1} <ArrowRight />
            </small>
            {q.title || "Your question here"}
            {q.required && "*"}
          </h2>
          {q.description && <p>{q.description}</p>}
          <fieldset disabled={busy}>
            {options.length ? (
              <div className={q.kind === "Rating" ? "stars row" : "picks"}>
                {options.map((o, i) => (
                  <button
                    key={i}
                    aria-pressed={o === v}
                    onClick={(e) => {
                      change(v === o ? "" : o);
                      e.currentTarget.blur();
                    }}
                  >
                    {q.kind === "Rating" ? (
                      <>
                        <Star
                          fill={Number(v) >= i + 1 ? "currentColor" : "none"}
                        />
                        {o}
                      </>
                    ) : (
                      <>
                        <kbd>{String.fromCharCode(65 + i)}</kbd>
                        {o}
                        {v === o && <Check />}
                      </>
                    )}
                  </button>
                ))}
              </div>
            ) : q.kind === "Dropdown" ? (
              <select
                autoFocus
                value={v}
                onChange={(e) => change(e.target.value)}
              >
                <option value="">Select an option</option>
                {q.options.map((o, i) => (
                  <option key={i}>{o}</option>
                ))}
              </select>
            ) : q.kind === "Long text" ? (
              <>
                <textarea
                  autoFocus
                  maxLength={5000}
                  placeholder="Type your answer here..."
                  value={v}
                  onChange={(e) => change(e.target.value)}
                />
                <small>Shift ⇧ + Enter ↵ for a new line</small>
              </>
            ) : (
              <input
                autoFocus
                maxLength={5000}
                inputMode={
                  q.kind === "Number"
                    ? "decimal"
                    : q.kind === "Email"
                      ? "email"
                      : "text"
                }
                value={v}
                onChange={(e) => change(e.target.value)}
                placeholder={
                  q.kind === "Email"
                    ? "name@example.com"
                    : "Type your answer here..."
                }
              />
            )}
            {error && <div role="alert">{error}</div>}
            <div className="row confirm">
              <button onClick={next}>
                {busy
                  ? "Sending…"
                  : last
                    ? preview
                      ? "Finish preview"
                      : "Submit"
                    : v || q.required
                      ? "OK"
                      : "Skip"}{" "}
                <Check />
              </button>
              <small>
                press <b>Enter ↵</b>
              </small>
            </div>
          </fieldset>
        </section>
      ) : (
        <section className="thank">
          <Check />
          <h2>{qs.length ? form.thanks : "Add a question to preview"}</h2>
          {preview && qs.length > 0 && (
            <button
              onClick={() => {
                set({});
                move(0);
              }}
            >
              Restart preview
            </button>
          )}
        </section>
      )}
      <footer className="row">
        {q && (
          <>
            {index + 1} / {qs.length}
            <button
              aria-label="Previous"
              disabled={busy || !index}
              onClick={() => move(index - 1)}
            >
              <ChevronUp />
            </button>
            <button aria-label="Next" disabled={busy} onClick={next}>
              <ChevronDown />
            </button>
          </>
        )}
        <b>Powered by Typeform</b>
      </footer>
    </div>
  );
}
