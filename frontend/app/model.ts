import {
  AlignLeft,
  AlignJustify,
  ListChecks,
  ChevronDown,
  Mail,
  Hash,
  ToggleLeft,
  Paperclip,
  Star,
} from "lucide-react";
export const types = {
  "Short text": AlignLeft,
  "Long text": AlignJustify,
  "Multiple choice": ListChecks,
  Dropdown: ChevronDown,
  Email: Mail,
  Number: Hash,
  "Yes/No": ToggleLeft,
  Rating: Star,
  "File upload": Paperclip,
};
export type Kind = keyof typeof types;
export type Question = {
  id: string;
  kind: Kind;
  title: string;
  description: string;
  when?: string;
  jump?: string;
  required: boolean;
  options: string[];
};
export type FormDataSet = {
  id: string;
  title: string;
  questions: Question[];
  collect?: boolean;
  published: boolean;
  version: number;
  color: string;
  background?: string;
  font?: string;
  thanks: string;
  cover: number;
  count: number;
  updated: string;
};
export type Answers = Record<string, string>;
export type Entry = {
  id: number;
  date: string;
  name?: string;
  email?: string;
  unread?: boolean;
  questions: Question[];
  answers: Answers;
};
export const kinds = Object.keys(types) as Kind[];
export const choices = (q: Question) =>
  q.kind === "Multiple choice" || q.kind === "Dropdown";
export function question(kind: Kind): Question {
  return {
    kind,
    id: crypto.randomUUID(),
    title: "",
    description: "",
    required: false,
    options: choices({ kind } as Question) ? ["Choice 1", "Choice 2"] : [],
  };
}
export async function api(path: string, method = "GET", body?: unknown) {
  const r = await fetch("/api/" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (r.status === 401 && path !== "login")
    window.dispatchEvent(new Event("signed-out"));
  const result = await r.json();
  if (!r.ok)
    throw Error(
      typeof result.detail === "string"
        ? result.detail
        : "Please check your entries",
    );
  return result;
}
export const link = (id: string) => location.origin + "/?form=" + id;
export const date = (s: string) =>
  new Date(s.replace(" ", "T") + "Z").toLocaleString();
export function pathFor(questions: Question[], answers: Answers) {
  const path: Question[] = [];
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    path.push(q);
    if (q.jump && answers[q.id] === q.when) {
      if (q.jump === "$end") break;
      const target = questions.findIndex((x) => x.id === q.jump);
      if (target > i) i = target - 1;
    }
  }
  return path;
}

export function theme(f: FormDataSet) {
  const background = f.background || "#ffffff";
  const [r, g, b] = [1, 3, 5].map((i) =>
    parseInt(background.slice(i, i + 2), 16),
  );
  const dark = r * 0.299 + g * 0.587 + b * 0.114 < 140;
  const [ar, ag, ab] = [1, 3, 5].map((i) =>
    parseInt(f.color.slice(i, i + 2), 16),
  );
  return {
    "--button-ink":
      ar * 0.299 + ag * 0.587 + ab * 0.114 > 150 ? "#161619" : "white",
    backgroundColor: background,
    color: dark ? "white" : "#232321",
    fontFamily:
      f.font && f.font !== "Inter" ? f.font : "'Inter Variable',sans-serif",
    "--accent": f.color,
  };
}

export function validate(q: Question, v: string) {
  if (!v.trim()) return q.required ? "Please fill this in" : "";
  if (q.kind === "Email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v))
    return "Enter a valid email address";
  if (q.kind === "Number" && !/^-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/.test(v))
    return "Enter a valid number";
  return "";
}
