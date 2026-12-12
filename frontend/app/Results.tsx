import { useEffect, useState } from "react";
import { api, date, Entry, Question } from "./model";
import { X } from "lucide-react";

export function Results({
  id,
  count,
  unread,
  refreshInbox,
}: {
  id: string;
  count: number;
  unread: number;
  refreshInbox: () => void;
}) {
  const [partial, showPartial] = useState(false);
  const [incomplete, setIncomplete] = useState<Entry[]>([]);
  const [complete, set] = useState<Entry[]>([]),
    [message, error] = useState("Loading…"),
    [entry, open] = useState<Entry>(),
    [summary, toggle] = useState(false);
  async function read(rid: number) {
    try {
      await api("forms/" + id + "/read/" + rid, "POST");
      set((rows) =>
        rows.map((r) => (!rid || rid === r.id ? { ...r, unread: false } : r)),
      );
      refreshInbox();
    } catch {
      window.alert("Could not mark as read. Please retry.");
    }
  }
  useEffect(() => {
    api("forms/" + id + "/partials")
      .then(setIncomplete)
      .catch((e) => error(e.message));
    api("forms/" + id + "/responses")
      .then((rows) => {
        set(rows);
        error("No submissions yet");
      })
      .catch((e) => error(e.message));
  }, [id, count, unread]);
  const total = complete.length + incomplete.length;
  const data = partial ? incomplete : complete;
  const key = (q: Question) => JSON.stringify([q.id, q.title, q.kind]);
  const questions = Array.from(
    new Map(
      data.flatMap((r) => r.questions.map((q) => [key(q), q] as const)),
    ).values(),
  );
  function answer(r: Entry, q: Question) {
    return r.questions.some((item) => key(item) === key(q))
      ? r.answers[q.id] || ""
      : "";
  }
  function exportCSV() {
    function cell(value: string) {
      const safe = /^[\s]*[=+@-]/.test(value) ? "'" + value : value;
      return '"' + safe.replaceAll('"', '""') + '"';
    }
    const rows = [
      [
        partial ? "Last activity (UTC)" : "Submitted (UTC)",
        ...(partial ? [] : ["Name", "Email", "Status"]),
        ...questions.map((q) => q.title),
      ],
      ...data.map((r) => [
        r.date,
        ...(partial
          ? []
          : [
              r.name || "Anonymous",
              r.email || "",
              r.unread ? "New" : "Viewed",
            ]),
        ...questions.map((q) => answer(r, q)),
      ]),
    ];
    const csv = rows.map((row) => row.map(cell).join(",")).join("\r\n");
    const url = URL.createObjectURL(
      new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = (partial ? "partial-" : "responses-") + id + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <main className="results">
      <div className="row">
        <h1>Results</h1>
        <button
          className={!summary && !partial ? "active" : ""}
          onClick={() => {
            showPartial(false);
            toggle(false);
          }}
        >
          Responses ({complete.length})
        </button>
        <button
          className={summary ? "active" : ""}
          onClick={() => {
            showPartial(false);
            toggle(true);
          }}
        >
          Summary
        </button>
        <button
          className={partial ? "active" : ""}
          onClick={() => {
            showPartial(true);
            toggle(false);
          }}
        >
          Partial ({incomplete.length})
        </button>
        {!partial && unread > 0 && (
          <button onClick={() => read(0)}>Mark all as read</button>
        )}
        <button className="black" disabled={!data.length} onClick={exportCSV}>
          Export CSV
        </button>
      </div>
      <p>
        {total} started · {complete.length} completed ·{" "}
        {total ? Math.round((100 * complete.length) / total) + "%" : "—"}{" "}
        completion rate
      </p>
      {!data.length ? (
        <p>{partial ? "No partial responses" : message}</p>
      ) : summary ? (
        questions.map((q) => {
          const values = data.map((r) => answer(r, q)).filter((v) => v.trim());
          return (
            <article key={key(q)}>
              <h3>{q.title}</h3>
              <p>{values.length} answered</p>
              {["Multiple choice", "Dropdown", "Yes/No", "Rating"].includes(
                q.kind,
              ) &&
                Array.from(new Set(values)).map((v) => {
                  const count = values.filter((s) => s === v).length;
                  return (
                    <div className="row" key={v}>
                      {v}
                      <progress max={values.length} value={count} />
                      {count}
                    </div>
                  );
                })}
            </article>
          );
        })
      ) : (
        <div className="table">
          <table>
            <thead>
              <tr>
                <th>{partial ? "Last activity" : "Submitted"}</th>
                {!partial && (
                  <>
                    <th>Status</th>
                    <th>Name</th>
                    <th>Email</th>
                  </>
                )}
                {questions.map((q) => (
                  <th key={key(q)}>{q.title}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr
                  key={r.id}
                  onClick={() => {
                    open(r);
                    if (!partial && r.unread) read(r.id);
                  }}
                >
                  <td>
                    <button>{date(r.date)}</button>
                  </td>
                  {!partial && (
                    <>
                      <td>
                        {r.unread ? (
                          <span className="unread">New</span>
                        ) : (
                          "Viewed"
                        )}
                      </td>
                      <td>{r.name || "Anonymous"}</td>
                      <td>{r.email || "—"}</td>
                    </>
                  )}
                  {questions.map((q) => (
                    <td key={key(q)}>{answer(r, q) || "—"}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {entry && (
        <div className="shade">
          <div className="dialog">
            <div className="row">
              <h3>{date(entry.date)}</h3>
              <button onClick={() => open(undefined)}>
                <X />
              </button>
            </div>
            {!partial && (
              <p>
                <b>{entry.name || "Anonymous"}</b> {entry.email}
              </p>
            )}
            {entry.questions.map((q) => (
              <div key={q.id}>
                <b>{q.title}</b>
                <p>
                  {q.kind === "File upload" && entry.answers[q.id] ? (
                    <a
                      href={
                        "/api/forms/" + id + "/files/" + entry.id + "/" + q.id
                      }
                      download={entry.answers[q.id]}
                    >
                      {entry.answers[q.id]}
                    </a>
                  ) : (
                    entry.answers[q.id] || "—"
                  )}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </main>
  );
}
