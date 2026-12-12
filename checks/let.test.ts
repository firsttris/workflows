import { describe, expect, it, spyOn } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DEFAULT_EXCLUDE, resolveConfig, selects } from "./config.ts";
import {
  allowlistLines,
  excessLets,
  letDeclarations,
  letsOf,
  parseAllowlist,
  removableLets,
  runLet,
} from "./let.ts";
import { type Language, MESSAGES } from "./messages.ts";

describe("letDeclarations", () => {
  it("finds let in every form, with its line and the names without their type", () => {
    const code = [
      "let x: number = 1, y;",
      "for (let i = 0; i < 3; i++) {}",
      "for (let k of list) {}",
      "let [a, b] = pair;",
      "let { c, d: e }: T = object;",
      "export let f;",
      "function g() {",
      "  let h = 2;",
      "}",
      "let done!: () => void;",
    ].join("\n");
    expect(letDeclarations("a.ts", code)).toEqual([
      { line: 1, declaration: "let x, y" },
      { line: 2, declaration: "let i" },
      { line: 3, declaration: "let k" },
      { line: 4, declaration: "let [a, b]" },
      { line: 5, declaration: "let { c, d: e }" },
      { line: 6, declaration: "let f" },
      { line: 8, declaration: "let h" },
      { line: 10, declaration: "let done!" },
    ]);
  });

  it("skips const, var and let in strings, templates, comments and as a name", () => {
    const code = [
      "// let a = 1",
      "/* let b */",
      'const s = "let c = 1";',
      "const t = `#let d = 1`;",
      "var e = 1;",
      "const let_ = { let: 1 };",
      "const f = let_.let;",
    ].join("\n");
    expect(letDeclarations("a.ts", code)).toEqual([]);
  });

  it("reads TSX and JavaScript and counts lines after umlauts and emoji right", () => {
    expect(
      letDeclarations("a.tsx", 'const ä = "😀";\nconst A = () => <div>let</div>;\nlet b = <A />;'),
    ).toEqual([{ line: 3, declaration: "let b" }]);
    expect(letDeclarations("a.mjs", "export default function () {\n  let z = 1;\n}")).toEqual([
      { line: 2, declaration: "let z" },
    ]);
  });

  it("skips a let marked `let: <reason>` in the comments directly above its line", () => {
    const code = [
      "// let: cursor of the search",
      "let a = 1;",
      "// let: cursor, over two lines",
      "// of comment",
      "let c = 0;",
      "while (c < 3) {",
      "  /* other note */",
      "  // let: counter of the loop",
      "  for (let i = 0; i < 3; i++) {}",
      "}",
      "/** let: in a doc comment */",
      "export let b;",
    ].join("\n");
    expect(letDeclarations("a.ts", code)).toEqual([]);
  });

  it("counts a let whose marker has no reason, stands apart or belongs to other code", () => {
    const code = [
      "// let:",
      "let a = 1;",
      "// let: an empty line follows",
      "",
      "let b = 1;",
      "// let: for the const below",
      "const c = 1;",
      "let d = 1;",
      "const e = 1; // let: after code",
      "let f = 1;",
      "// see let: no marker",
      "let g = 1;",
      "let h = 1; // let: on the same line",
    ].join("\n");
    expect(letDeclarations("a.ts", code).map(({ declaration }) => declaration)).toEqual([
      "let a",
      "let b",
      "let d",
      "let f",
      "let g",
      "let h",
    ]);
  });

  it("does not take the star of the next line in a block comment as the reason", () => {
    const code = ["/**", " * let:", " *", " */", "let a = 1;"].join("\n");
    expect(letDeclarations("a.ts", code).map(({ declaration }) => declaration)).toEqual(["let a"]);
  });

  it("aborts on a file it cannot parse instead of passing it as free of let", () => {
    // JSX in a .js file: oxc gives an empty program, and the file would pass unread
    expect(() => letDeclarations("a.js", "let x = <div />;")).toThrow(/^a\.js: cannot be parsed/);
    expect(() => letDeclarations("a.js", "let x = <div />;", MESSAGES.de.let)).toThrow(
      /^a\.js: nicht lesbar/,
    );
  });
});

describe("excessLets", () => {
  const found = {
    "a.ts": [
      { line: 1, declaration: "let i" },
      { line: 5, declaration: "let i" },
      { line: 9, declaration: "let sum" },
    ],
  };

  it("lets listed declarations pass, also moved and fewer", () => {
    const allowed = { "a.ts": { "let i": 2, "let sum": 1 } };
    expect(excessLets(found, allowed)).toEqual([]);
    expect(excessLets({ "a.ts": [{ line: 30, declaration: "let i" }] }, allowed)).toEqual([]);
  });

  it("reports a new let and one more often than allowed, with file, line and the way out", () => {
    const reports = excessLets(found, { "a.ts": { "let i": 1 } });
    expect(reports.map((r) => r.file)).toEqual(["a.ts:1", "a.ts:5", "a.ts:9"]);
    expect(reports[2]?.message).toBe(
      "`let sum`: no `let` (1 in the file, 0 allowed). Instead, first extract a function that returns the value, else `const` with expressions, map/filter/reduce or Array.from. Where a loop with a cursor reads clearer, `// let: <reason>` on the line above.",
    );
  });

  it("reports let in a file that is not on the list", () => {
    expect(excessLets({ "new.ts": [{ line: 2, declaration: "let x" }] }, {}).map((r) => r.file)).toEqual([
      "new.ts:2",
    ]);
  });
});

describe("removableLets", () => {
  it("names entries that occur less often or no more", () => {
    const reports = removableLets(
      { "a.ts": [{ line: 1, declaration: "let i" }] },
      { "a.ts": { "let i": 2 }, "gone.ts": { "let x": 1 } },
    );
    expect(reports).toEqual([
      { file: "a.ts", message: "`let i` 1 time(s) instead of 2: `checks let --clean` lowers the allowlist." },
      {
        file: "gone.ts",
        message: "`let x` 0 time(s) instead of 1: `checks let --clean` lowers the allowlist.",
      },
    ]);
  });
});

describe("allowlistLines and parseAllowlist", () => {
  const found = {
    "src/b.ts": [{ line: 1, declaration: "let { c, d: e }" }],
    "src/my file.ts": [
      { line: 1, declaration: "let x" },
      { line: 2, declaration: "let x" },
    ],
    "src/a.ts": [
      { line: 1, declaration: "let z" },
      { line: 2, declaration: "let [a, b]" },
    ],
  };

  it("--init lists every let as `<count> <file> <declaration>`, sorted, and reads back the same", () => {
    const lines = allowlistLines(found);
    expect(lines).toEqual([
      "1 src/a.ts let [a, b]",
      "1 src/a.ts let z",
      "1 src/b.ts let { c, d: e }",
      "2 src/my file.ts let x",
    ]);
    expect(parseAllowlist(lines)).toEqual({
      "src/a.ts": { "let [a, b]": 1, "let z": 1 },
      "src/b.ts": { "let { c, d: e }": 1 },
      "src/my file.ts": { "let x": 2 },
    });
  });

  it("--clean keeps at most the count the list granted and drops what is gone", () => {
    expect(allowlistLines(found, { "src/my file.ts": { "let x": 1 }, "src/a.ts": { "let z": 3 } })).toEqual([
      "1 src/a.ts let z",
      "1 src/my file.ts let x",
    ]);
  });
});

describe("resolveConfig for let", () => {
  it("leaves out tests by default and takes the globs of fileSize unless it has its own", () => {
    expect(resolveConfig({}).let).toBeUndefined();
    expect(resolveConfig({ fileSize: { include: ["src/**/*.ts"] }, let: {} }).let).toEqual({
      include: ["src/**/*.ts"],
      exclude: DEFAULT_EXCLUDE,
      allowlist: ".checks/let.txt",
      files: "git",
      requireList: false,
    });
    expect(resolveConfig({ let: { include: ["lib/**/*.js"] } }).let?.include).toEqual(["lib/**/*.js"]);
  });

  it("leaves out test folders and generated code by default, as the other checks do", () => {
    const config = resolveConfig({ let: {} }).let ?? (undefined as never);
    const read = (path: string) => selects(path, config.include, config.exclude);
    expect(
      ["src/test/setup.ts", "tests/helper.ts", "src/routeTree.gen.ts", "src/env.d.ts"].filter(read),
    ).toEqual([]);
    expect(read("src/a.ts")).toBe(true);
  });

  it("reads .mts and .cts by default, which isScript takes as scripts", () => {
    const config = resolveConfig({ let: {} }).let ?? (undefined as never);
    expect(
      ["src/a.mts", "src/b.cts"].filter((path) => selects(path, config.include, config.exclude)),
    ).toEqual(["src/a.mts", "src/b.cts"]);
  });
});

describe("runLet", () => {
  /** Runs the check in a folder of files, printing into arrays instead of the terminal */
  function run(
    files: Record<string, string>,
    list: string[],
    mode: "check" | "init" | "clean" = "check",
    language: Language = "en",
  ) {
    const root = mkdtempSync(join(tmpdir(), "checks-"));
    for (const [path, code] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), code);
    }
    mkdirSync(join(root, ".checks"));
    writeFileSync(join(root, ".checks/let.txt"), list.map((line) => `${line}\n`).join(""));
    const config = resolveConfig({ language, let: { include: ["src/**"], files: "disk" } });
    const out: string[] = [];
    const err: string[] = [];
    const log = spyOn(console, "log").mockImplementation((line: string) => out.push(line));
    const error = spyOn(console, "error").mockImplementation((line: string) => err.push(line));
    const cwd = process.cwd();
    process.chdir(root);
    try {
      const failed = runLet(config.let ?? (undefined as never), mode, MESSAGES[config.language]);
      return { failed, out, err, list: readFileSync(join(root, ".checks/let.txt"), "utf8") };
    } finally {
      process.chdir(cwd);
      log.mockRestore();
      error.mockRestore();
    }
  }
  const files = {
    "src/old.ts": "let a = 1;\nlet a2 = 2;\n",
    "src/new.ts": "const x = 1;\nlet b = x;\n",
    "src/new.test.ts": "let t = 1;\n",
    "src/e2e/page.ts": "let p = 1;\n",
    "src/notes.md": "let m = 1;\n",
  };
  const list = ["# old ones", "1 src/old.ts let a", "1 src/old.ts let a2", "2 src/gone.ts let g"];

  it("fails on a new let outside tests and names the entries that can go", () => {
    expect(run(files, list)).toMatchObject({
      failed: true,
      out: ["note: src/gone.ts  `let g` 0 time(s) instead of 2: `checks let --clean` lowers the allowlist."],
      err: [
        "src/new.ts:2  `let b`: no `let` (1 in the file, 0 allowed). Instead, first extract a function that returns the value, else `const` with expressions, map/filter/reduce or Array.from. Where a loop with a cursor reads clearer, `// let: <reason>` on the line above.",
        "\nlet: 1 new `let` declaration(s), not in .checks/let.txt",
      ],
    });
  });

  it("prints Haben's German messages with language de", () => {
    expect(run(files, list, "check", "de")).toMatchObject({
      out: [
        "Hinweis: src/gone.ts  `let g` noch 0× statt 2×: kann mit `bun checks let --clean` aus .checks/let.txt.",
      ],
      err: [
        "src/new.ts:2  `let b`: kein `let` (1× in der Datei, erlaubt 0). Stattdessen zuerst eine Funktion extrahieren, die den Wert zurückgibt, sonst `const` mit Ausdrücken, map/filter/reduce oder Array.from. Wo eine Schleife mit Cursor klarer ist, `// let: <Grund>` in die Zeile darüber.",
        "\nKein let: 1 neue `let`-Deklaration, nicht in .checks/let.txt",
      ],
    });
  });

  it("passes when every let is on the list", () => {
    expect(run({ "src/old.ts": files["src/old.ts"] }, list.slice(0, 3))).toMatchObject({
      failed: false,
      out: [],
      err: [],
    });
  });

  it("--init writes every let, --clean only the listed ones that remain", () => {
    expect(run(files, list, "init")).toMatchObject({
      failed: false,
      out: [".checks/let.txt: 3 declaration(s)"],
    });
    expect(run(files, list, "init").list).toEndWith(
      "\n1 src/new.ts let b\n1 src/old.ts let a\n1 src/old.ts let a2\n",
    );
    expect(run(files, list, "clean").list).toEndWith("lowers it.\n1 src/old.ts let a\n1 src/old.ts let a2\n");
  });

  it("aborts on a file that cannot be parsed", () => {
    expect(() => run({ "src/a.js": "let x = <div />;" }, [])).toThrow("src/a.js: cannot be parsed");
  });
});

describe("letsOf", () => {
  it("reads the files git knows, also new ones, and only scripts", () => {
    const root = mkdtempSync(join(tmpdir(), "checks-"));
    for (const [path, code] of Object.entries({ "src/a.ts": "let a;\n", "src/b.rs": "let b = 1;\n" })) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), code);
    }
    Bun.spawnSync(["git", "init", "-q"], { cwd: root });
    const config = resolveConfig({ let: { include: ["src/**"] } }).let ?? (undefined as never);
    expect(letsOf(config, root)).toEqual({ "src/a.ts": [{ line: 1, declaration: "let a" }] });
  });
});
