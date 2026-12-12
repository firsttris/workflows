import { readFileSync } from "node:fs";
import { parseSync } from "oxc-parser";
import { diskFiles, isScript, type LetConfig, projectFiles, readList, selects, writeList } from "./config.ts";
import { MESSAGES, type Messages } from "./messages.ts";

/*
 * No `let` in production code: a `let` mostly stands for a missing function that returns the value. Tests are left
 * out through `exclude`. The declarations are found in the syntax tree of oxc-parser, not in the text, so that `let`
 * in strings and comments does not count; every form counts: `let x`, `for (let …)`, `let [a] =`, `let { a } =`.
 * Old ones are on the allowlist per file and declaration (`let` and its names) with their count, so moving one
 * within its file is no error; a file that cannot be parsed aborts the check instead of passing unread.
 * A `let` on purpose, where a loop with a cursor reads clearer than recursion or a `reduce` that mutates, carries
 * `// let: <reason>` in the comments on the lines directly above it and does not count.
 */

export type Finding = { line: number; declaration: string };
/** File → declaration → count */
export type Allowed = Record<string, Record<string, number>>;
export type Report = { file: string; message: string };

type Node = { start: number; end: number; typeAnnotation?: { start: number } | null };
type Declaration = { kind: string; start: number; declarations: { id: Node }[] };

/** The names without their type, whitespace collapsed: `let x: number = 1, [a, b] = l` gives `x, [a, b]` */
const names = (code: string, declaration: Declaration) =>
  declaration.declarations
    .map(({ id }) =>
      code
        .slice(id.start, id.typeAnnotation?.start ?? id.end)
        .replace(/\s+/g, " ")
        .trim(),
    )
    .join(", ");

const isLet = (value: object): value is Declaration =>
  (value as { type?: unknown }).type === "VariableDeclaration" && (value as Declaration).kind === "let";

/** Every `let` declaration below a node of the syntax tree, nested ones too */
const letNodes = (value: unknown): Declaration[] => {
  if (Array.isArray(value)) return value.flatMap(letNodes);
  if (value === null || typeof value !== "object") return [];
  return [...(isLet(value) ? [value] : []), ...Object.values(value).flatMap(letNodes)];
};

type Comment = { value: string; start: number; end: number };

/** `let:` and a reason at the start of a comment, once the stars that open the lines of a block comment are gone */
const MARKER = /^\s*let:\s*\S/;

/** The text of a comment without the stars at the start of its lines, so that ` *` on the next line is no reason */
const commentText = (value: string) => value.replace(/^[ \t]*\*+/gm, "");

/** Start of the line that holds `at` */
const lineStart = (code: string, at: number) => code.lastIndexOf("\n", at - 1) + 1;

/**
 * The comments on their own lines directly above `edge` (no code, no empty line in between), nearest first; as deep
 * as the comment block is long
 */
function commentsAbove(code: string, comments: readonly Comment[], edge: number): Comment[] {
  const above = comments.findLast((comment) => comment.end <= edge);
  if (!above) return [];
  const gap = code.slice(above.end, edge);
  const ownLine = code.slice(lineStart(code, above.start), above.start).trim() === "";
  if (gap.trim() !== "" || gap.split("\n").length > 2 || !ownLine) return [];
  return [above, ...commentsAbove(code, comments, above.start)];
}

/** Marked on purpose: a comment directly above the line of the declaration starts with `let:` and a reason */
const marked = (code: string, comments: readonly Comment[], declaration: Declaration) =>
  commentsAbove(code, comments, lineStart(code, declaration.start)).some(({ value }) =>
    MARKER.test(commentText(value)),
  );

/**
 * Every `let` declaration with its line, in the order of the code, without the ones marked `// let: <reason>`; the
 * file name only sets the language
 */
export function letDeclarations(file: string, code: string, text = MESSAGES.en.let): Finding[] {
  const { program, comments, errors } = parseSync(file, code);
  // On a parse error the tree is empty or partial, and the file would pass unread
  if (errors.length > 0) throw new Error(text.unreadable(file, errors[0]?.message ?? ""));
  return letNodes(program)
    .filter((declaration) => !marked(code, comments, declaration))
    .sort((a, b) => a.start - b.start)
    .map((declaration) => ({
      line: code.slice(0, declaration.start).split("\n").length,
      declaration: `let ${names(code, declaration)}`,
    }));
}

/** How often each declaration occurs */
const countOf = (findings: Finding[]): Record<string, number> =>
  Object.fromEntries(
    [...Map.groupBy(findings, ({ declaration }) => declaration)].map(([declaration, all]) => [
      declaration,
      all.length,
    ]),
  );

/** Allowlist lines `<count> <file> <declaration>`; the declaration starts with `let` */
export function parseAllowlist(lines: string[]): Allowed {
  const entries = lines.map((line) => {
    const [, count = "0", file = "", declaration = ""] = /^(\d+)\s+(.+?)\s+(let\b.*)$/.exec(line) ?? [];
    return { file, declaration, count: Number(count) };
  });
  return Object.fromEntries(
    [...Map.groupBy(entries, ({ file }) => file)].map(([file, all]) => [
      file,
      Object.fromEntries(all.map(({ declaration, count }) => [declaration, count])),
    ]),
  );
}

/** Errors: the `let` of a declaration that occurs in its file more often than the allowlist grants */
export function excessLets(
  found: Record<string, Finding[]>,
  allowed: Allowed,
  text = MESSAGES.en.let,
): Report[] {
  return Object.entries(found).flatMap(([file, findings]) => {
    const counts = countOf(findings);
    return findings
      .map((finding) => ({
        ...finding,
        count: counts[finding.declaration] ?? 0,
        limit: allowed[file]?.[finding.declaration] ?? 0,
      }))
      .filter(({ count, limit }) => count > limit)
      .map(({ line, declaration, count, limit }) => ({
        file: `${file}:${line}`,
        message: text.newLet(declaration, count, limit),
      }));
  });
}

/** Hints: allowlist entries that occur less often or no more */
export function removableLets(
  found: Record<string, Finding[]>,
  allowed: Allowed,
  allowlist = "",
  text = MESSAGES.en.let,
): Report[] {
  return Object.entries(allowed).flatMap(([file, declarations]) => {
    const counts = countOf(found[file] ?? []);
    return Object.entries(declarations)
      .filter(([declaration, limit]) => (counts[declaration] ?? 0) < limit)
      .map(([declaration, limit]) => ({
        file,
        message: text.removable(declaration, counts[declaration] ?? 0, limit, allowlist),
      }));
  });
}

/**
 * The lines of the allowlist, sorted: with `previous` (`--clean`) at most the count it granted, without (`--init`)
 * every `let` there is
 */
export function allowlistLines(found: Record<string, Finding[]>, previous?: Allowed): string[] {
  return Object.entries(found)
    .flatMap(([file, findings]) =>
      Object.entries(countOf(findings)).map(([declaration, count]) => ({
        file,
        declaration,
        count: previous ? Math.min(count, previous[file]?.[declaration] ?? 0) : count,
      })),
    )
    .filter(({ count }) => count > 0)
    .sort((a, b) => a.file.localeCompare(b.file) || a.declaration.localeCompare(b.declaration))
    .map(({ file, declaration, count }) => `${count} ${file} ${declaration}`);
}

export function letsOf(config: LetConfig, root = ".", text = MESSAGES.en.let): Record<string, Finding[]> {
  return Object.fromEntries(
    (config.files === "disk" ? diskFiles(config.include, root) : projectFiles(root))
      .filter((file) => isScript(file) && selects(file, config.include, config.exclude))
      .map((file) => [file, letDeclarations(file, readFileSync(`${root}/${file}`, "utf8"), text)]),
  );
}

const header = `\`let\` declarations from before the check, per file with their count (checks let,
firsttris/workflows). The count may only go down; \`checks let --clean\` lowers it.`;

/** Prints the reports; true if there is an error */
export function runLet(
  config: LetConfig,
  mode: "check" | "init" | "clean",
  messages: Messages = MESSAGES.en,
): boolean {
  const text = messages.let;
  const found = letsOf(config, ".", text);
  const allowed = parseAllowlist(readList(config.allowlist, config.requireList));
  if (mode !== "check") {
    const lines = allowlistLines(found, mode === "clean" ? allowed : undefined);
    writeList(config.allowlist, header, lines);
    const written = text.written(config.allowlist, lines.length);
    if (written !== undefined) console.log(written);
    return false;
  }
  for (const { file, message } of removableLets(found, allowed, config.allowlist, text))
    console.log(`${text.note}${file}  ${message}`);
  const errors = excessLets(found, allowed, text);
  for (const { file, message } of errors) console.error(`${file}  ${message}`);
  if (errors.length > 0) console.error(text.summary(errors.length, config.allowlist));
  return errors.length > 0;
}
