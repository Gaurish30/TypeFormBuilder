import { useState, useRef, useEffect, CSSProperties } from "react";
import { ArrowRight, Check, ChevronDown, ChevronUp, Star } from "lucide-react";
import { FormDataSet, Answers, api, validate, pathFor, theme } from "./model";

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
  const [session] = useState(() => crypto.randomUUID());
  const files = useRef<Answers>({});
  const started = useRef(false);
  const contact = [
    {
      id: "$name",
      kind: "Short text" as const,
      title: "What’s your full name?",
      description:
        "The creator will receive your name and email with your submission.",
      required: true,
      options: [],
    },
    {
      id: "$email",
      kind: "Email" as const,
      title: "What’s your email address?",
      description: "Your details will be sent only when you submit.",
      required: true,
      options: [],
    },
  ];
  const path = pathFor(form.questions, answers);
  const qs = form.collect ? [...contact, ...path] : path,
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
  const progress = useRef(Promise.resolve());
  function record(values: Answers) {
    if (preview) return;
    progress.current = progress.current
      .then(() =>
        api("public/" + form.id + "/progress", "POST", {
          session,
          version: form.version,
          answers: values,
        }),
      )
      .catch(() => undefined);
  }
  function change(value: string) {
    if (!started.current) {
      started.current = true;
      record({});
    }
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
    const reached = qs.slice(0, index + 1);
    const values = Object.fromEntries(
      reached
        .filter((x) => !x.id.startsWith("$") && x.kind !== "File upload")
        .map((x) => [x.id, answers[x.id] || ""]),
    );
    if (!last) record(values);
    if (last && !preview) {
      wait(true);
      try {
        await api("public/" + form.id, "POST", {
          name: answers.$name,
          email: answers.$email,
          answers: Object.fromEntries(
            path.map((x) => [x.id, answers[x.id] || ""]),
          ),
          files: Object.fromEntries(
            qs
              .filter((x) => x.kind === "File upload" && answers[x.id])
              .map((x) => [x.id, files.current[x.id]]),
          ),
          session,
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
    <div className="flow" style={theme(form) as CSSProperties}>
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
          {!preview && index === 0 && (
            <small className="notice">
              Starting counts as a visit. Answers are saved as you advance.
              Files are sent on submission.
            </small>
          )}
          <fieldset disabled={busy}>
            {q.kind === "File upload" ? (
              <>
                <label className="upload">
                  {v || "Choose file"}
                  <input
                    aria-label="Upload file"
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      e.target.value = "";
                      if (
                        file.size > 1048576 ||
                        !/^.{1,150}\.(pdf|png|jpe?g)$/i.test(file.name)
                      )
                        return warn("Choose a PNG, JPEG or PDF up to 1 MiB");
                      const reader = new FileReader();
                      wait(true);
                      reader.onload = () => {
                        files.current[q.id] = String(reader.result).split(
                          ",",
                        )[1];
                        change(file.name);
                      };
                      reader.onerror = () => warn("Could not read file");
                      reader.onloadend = () => wait(false);
                      reader.readAsDataURL(file);
                    }}
                  />
                </label>
                <small>PNG, JPEG or PDF · 1 MiB maximum</small>
                {v && (
                  <button
                    onClick={() => {
                      delete files.current[q.id];
                      change("");
                    }}
                  >
                    Remove file
                  </button>
                )}
              </>
            ) : options.length ? (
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
                maxLength={
                  q.id === "$name" ? 120 : q.id === "$email" ? 254 : 5000
                }
                autoComplete={
                  q.id === "$name"
                    ? "name"
                    : q.id === "$email"
                      ? "email"
                      : "off"
                }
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
