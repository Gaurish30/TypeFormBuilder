import {
  AlignLeft,
  AlignJustify,
  ListChecks,
  ChevronDown,
  Mail,
  Hash,
  ToggleLeft,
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
};
export type Kind = keyof typeof types;
export type Question = {
  id: string;
  kind: Kind;
  title: string;
  description: string;
  required: boolean;
  options: string[];
};
export type FormDataSet = {
  id: string;
  title: string;
  questions: Question[];
  published: boolean;
  version: number;
  color: string;
  thanks: string;
  cover: number;
  count: number;
  updated: string;
};
export type Answers = Record<string, string>;
export type Entry = {
  id: number;
  date: string;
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
export function validate(q: Question, v: string) {
  if (!v.trim()) return q.required ? "Please fill this in" : "";
  if (q.kind === "Email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v))
    return "Enter a valid email address";
  if (q.kind === "Number" && !/^-?(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/.test(v))
    return "Enter a valid number";
  return "";
}
