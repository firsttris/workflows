import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { type Config, isScript, matchesAny, readList, selects } from "./config.ts";
import { countLines } from "./file-size.ts";
import { functionLengthHints, type Hint } from "./function-length.ts";
import { propHints } from "./props.ts";

/*
 * Hints on a branch against its base, for rules a script cannot decide for sure: a function new or grown past the
 * limit, an allowlisted large file that grows, code changed without docs, a fix without a test. They never fail;
 * in GitHub Actions they appear as warnings on the check. The branch is compared with the merge base, not with
 * the tip of the base, so that commits of main a branch lags behind do not count.
 *
 * In a pull request the base comes from the event (GITHUB_EVENT_PATH, checkout with fetch-depth: 0); otherwise it
 * is `--base` (default origin/main), without a fetch.
 */

const git = (...args: string[]) =>
  execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    maxBuffer: 64 * 1024 * 1024,
  });

/** Content of a file at a commit; null if it does not exist there */
function contentAt(sha: string, file: string): string | null {
  try {
    return git("show", `${sha}:${file}`);
  } catch {
    return null;
  }
}

const isFix = (subject: string) => /^fix(\(.*\))?!?:|^fix\b/i.test(subject);

/** Code without docs, fix without test */
export function changeHints(files: string[], subjects: string[], config: Config["pr"]): string[] {
  const hints: string[] = [];
  const code = files.filter((file) => selects(file, config.code, config.tests));
  if (code.length > 0 && config.docs.length > 0 && !files.some((file) => matchesAny(file, config.docs)))
    hints.push("Code changed, but no docs: does a page describe the changed behaviour?");
  if (subjects.some(isFix) && !files.some((file) => matchesAny(file, config.tests)))
    hints.push("Fix without a changed test: a bug fix starts with a test that fails.");
  return hints;
}

/** Allowlisted large files that grow by `threshold` lines or more */
export function growthHints(
  grown: { file: string; before: number; after: number }[],
  threshold: number,
): string[] {
  return grown
    .filter(({ before, after }) => after - before >= threshold)
    .map(
      ({ file, before, after }) =>
        `${file} grows from ${before} to ${after} lines: can the new part go into a file of its own?`,
    );
}

function baseSha(base: string): string {
  const event = process.env.GITHUB_EVENT_PATH;
  if (event && existsSync(event)) {
    const sha = (JSON.parse(readFileSync(event, "utf8")) as { pull_request?: { base: { sha: string } } })
      .pull_request?.base.sha;
    if (sha) return sha;
  }
  return git("rev-parse", base).trim();
}

// A change to a separate props type can grow a component without touching the JSX file itself.
// Only consider direct named imports with an explicit extension, as in componentProps.
function propFiles(head: string, files: string[], config: NonNullable<Config["props"]>) {
  const sources = [...new Set(files.filter(isScript).map((file) => basename(file)))];
  if (sources.length === 0) return [];
  const matches = Bun.spawnSync(["git", "grep", "-l", "-z", "-F", "-f", "-", head, "--", "*.tsx", "*.jsx"], {
    stdin: Buffer.from(sources.join("\n")),
  });
  const importers = matches.stdout
    .toString()
    .split("\0")
    .map((line) => line.slice(head.length + 1));
  return [...new Set([...files, ...importers])].filter(
    (file) => /\.[jt]sx$/.test(file) && selects(file, config.include, config.exclude),
  );
}

/** Prints the hints; never fails */
export function runPr(config: Config, base: string): void {
  const head = git("rev-parse", "HEAD").trim();
  const mergeBase = git("merge-base", baseSha(base), head).trim();
  const range = `${mergeBase}..${head}`;
  const subjects = git("log", "--format=%s", range).split("\n").filter(Boolean);
  const files = git("diff", "--name-only", "-z", range).split("\0").filter(Boolean);
  // With -z each rename is three unquoted fields: status, old path, new path.
  const renames = git("diff", "--name-status", "-z", "-M", "--diff-filter=R", range).split("\0");
  const renamedFrom: Record<string, string | undefined> = Object.fromEntries(
    renames.flatMap((file, index) => (index % 3 === 2 ? [[file, renames[index - 1]]] : [])),
  );
  const before = (file: string) => contentAt(mergeBase, renamedFrom[file] ?? file);

  const hints: string[] = [...changeHints(files, subjects, config.pr)];
  if (config.fileSize) {
    const allowed = readList(config.fileSize.allowlist, config.fileSize.requireList);
    const grown = files
      .filter((file) => allowed.includes(file))
      .flatMap((file) => {
        const old = before(file);
        const now = contentAt(head, file);
        return old === null || now === null
          ? []
          : [{ file, before: countLines(old), after: countLines(now) }];
      });
    hints.push(...growthHints(grown, config.pr.grownLines));
  }
  const functions = config.functions;
  if (functions) {
    const changes = files
      .filter((file) => isScript(file) && selects(file, functions.include, functions.exclude))
      .flatMap((file) => {
        const after = contentAt(head, file);
        return after === null ? [] : [{ file, before: before(file), after }];
      });
    hints.push(
      ...functionLengthHints(changes, functions.max).map(({ file, message }: Hint) => `${file}: ${message}`),
    );
  }

  if (config.props) {
    const current = (file: string) => contentAt(head, file);
    const changes = propFiles(head, files, config.props).flatMap((file) => {
      const after = current(file);
      return after === null ? [] : [{ file, beforeFile: renamedFrom[file], before: before(file), after }];
    });
    hints.push(
      ...propHints(changes, config.props, (file) => contentAt(mergeBase, file), current).map(
        ({ file, message }) => `${file}: ${message}`,
      ),
    );
  }

  const inActions = process.env.GITHUB_ACTIONS === "true";
  for (const hint of hints) console.log(inActions ? `::warning title=Checks::${hint}` : `hint: ${hint}`);
  if (hints.length === 0) console.log("checks pr: no hints");
}
