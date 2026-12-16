import { expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

it("checks pr finds a new component and growth in a separate type without flagging unchanged code", () => {
  const cwd = mkdtempSync(join(tmpdir(), "checks-props-"));
  const run = (cmd: string, ...args: string[]) =>
    execFileSync(cmd, args, { cwd, encoding: "utf8", env: { ...process.env, GITHUB_EVENT_PATH: "" } });
  const git = (...args: string[]) => run("git", ...args);
  const write = (name: string, source: string) => writeFileSync(join(cwd, name), source);
  const commit = () => {
    git("add", ".");
    git("-c", "user.name=Check", "-c", "user.email=check@example.com", "commit", "-qm", "test");
  };
  try {
    git("init", "-q");
    write("checks.json", JSON.stringify({ props: { max: 1 } }));
    write("types.ts", "export type Props = { x:string; y:number }");
    write(
      "Edit.tsx",
      'import type { Props } from "./types.ts"; export function Edit(p:Props){return <div/>}',
    );
    write("Old.tsx", "function Old({a,b}) { return <div/> }");
    const cli = join(import.meta.dir, "cli.ts");
    run(process.execPath, cli, "props", "--init");
    const list = () => readFileSync(join(cwd, ".checks/props.txt"), "utf8");
    expect(list()).toContain("Edit.tsx Edit 2");
    expect(list()).toContain("Old.tsx Old 2");
    commit();
    write("types.ts", "export type Props = { x:string; y:number; z?:string }");
    write("New.tsx", "const Added = ({a,b}) => <div/>");
    commit();
    const result = run(process.execPath, cli, "pr", "--base", "HEAD~1");
    expect(result).toContain('component "Edit" grows from 2 to 3');
    expect(result).toContain('component "Added" is new with 2');
    expect(result).not.toContain("Old");
    write("Old.tsx", "function Old({a}) {return <div/>}");
    run(process.execPath, cli, "props", "--clean");
    expect(list()).not.toContain("Old.tsx");
    expect(list()).not.toContain("New.tsx");
    expect(list()).toContain("Edit.tsx Edit 2");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
