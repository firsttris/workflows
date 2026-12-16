import { expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
    const moved = (path: string) => `import type { Props } from "${path}/unchanged.ts";
export function Moved(props:Props){
  return <section><h2>Title</h2><p>{props.x}</p><p>{props.y}</p></section>
}`;
    write("unchanged.ts", "export type Props = { x:string; y:number }");
    write("Moved.tsx", moved("."));
    write("Old.tsx", "function Old({a,b}) { return <div/> }");
    write("Smaller.tsx", "function Smaller({a,b,c}) { return <div/> }");
    const cli = join(import.meta.dir, "cli.ts");
    run(process.execPath, cli, "props", "--init");
    const list = () => readFileSync(join(cwd, ".checks/props.txt"), "utf8");
    expect(list()).toContain("Edit.tsx Edit 2");
    expect(list()).toContain("Old.tsx Old 2");
    expect(list()).toContain("Smaller.tsx Smaller 3");
    commit();
    write("types.ts", "export type Props = { x:string; y:number; z?:string }");
    mkdirSync(join(cwd, "nested"));
    git("mv", "Moved.tsx", "nested/Verschoben-ä.tsx");
    write("nested/Verschoben-ä.tsx", moved(".."));
    write("Übersicht.tsx", "export function Summary({a,b}) { return <div/> }");
    write("New.tsx", "const Added = ({a,b}) => <div/>");
    commit();
    const result = run(process.execPath, cli, "pr", "--base", "HEAD~1");
    expect(result).toContain('component "Edit" grows from 2 to 3');
    expect(result).toContain('component "Added" is new with 2');
    expect(result).toContain('Übersicht.tsx: component "Summary" is new with 2');
    expect(result).not.toContain("Old");
    expect(result).not.toContain("Moved");
    write("Old.tsx", "function Old({a}) {return <div/>}");
    write("Smaller.tsx", "function Smaller({a,b}) { return <div/> }");
    run(process.execPath, cli, "props", "--clean");
    expect(list()).toContain("Smaller.tsx Smaller 2");
    expect(list()).not.toContain("Old.tsx");
    expect(list()).not.toContain("New.tsx");
    expect(list()).toContain("Edit.tsx Edit 2");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
