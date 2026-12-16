import { describe, expect, it } from "bun:test";
import { resolveConfig } from "./config.ts";
import { componentProps, inventory, propHints } from "./props.ts";

const file = "src/Edit.tsx";
const fields = (n: number) => Array.from({ length: n }, (_, i) => `p${i}: string`).join("; ");
const code = (n: number) => `export function Edit(props: { ${fields(n)} }) { return <form/>; }`;
const { props: config } = resolveConfig({ props: { include: ["src/**/*.tsx"], ignore: ["Field"] } });
if (!config) throw new Error("Missing props configuration");

describe("component props", () => {
  it("only inherits fileSize paths and file source when props are enabled", () => {
    const fileSize = { include: ["app/**/*.tsx"], exclude: ["app/vendor/**"], files: "disk" as const };
    expect(resolveConfig({ fileSize }).props).toBeUndefined();
    expect(resolveConfig({ fileSize, props: {} }).props).toMatchObject({ ...fileSize, max: 12 });
  });

  it("recognises JSX names starting with an uppercase letter outside ASCII", () => {
    const source = "export const Übersicht = ({a, b}) => <section/>;";
    expect(componentProps(file, source).get("Übersicht")).toBe(2);
  });

  it("counts outer keys, including optional props, callbacks and quoted attributes, once", () => {
    const source = `
      interface Base { a: string; optional?: { x: string; y: string }; onClick(): void }
      type More = Base & { a: string; "aria-label": string };
      interface Props extends More { b: boolean }
      export const Edit = ({a: label, ...rest}: Props) => <form/>;
      function Other({a: {x,y}, b = 1, ...rest}) { return <Edit/> }
      function helper({a,b}) { return a }
    `;
    expect(Object.fromEntries(componentProps(file, source))).toEqual({ Edit: 5, Other: 2 });
  });
  it("follows a relative named type import and stops at circular aliases", () => {
    const source = 'import type { Props as P } from "./types.ts"; function Edit(p: P) {return <form/>}';
    const types = (path: string) =>
      path === "src/types.ts" ? "export type Props = Props & { a: number; b: number }" : null;
    expect(componentProps(file, source, types).get("Edit")).toBe(2);
  });
  it("hints only when a component crosses the limit or grows further", () => {
    const change = (before: number | null, after: number) => ({
      file,
      before: before === null ? null : code(before),
      after: code(after),
    });
    expect(propHints([change(null, 12), change(13, 13), change(15, 14)], config)).toEqual([]);
    const hints = propHints([change(null, 13), change(12, 13), change(13, 14)], config);
    expect(hints).toHaveLength(3);
    expect(hints[0]?.message).toContain("Edit");
    expect(hints[2]?.message).toContain("13 to 14");
  });
  it("leaves form controls and tests out of both the hints and the inventory", () => {
    const after = code(14).replace("Edit", "Field");
    expect(
      propHints(
        [
          { file, before: null, after },
          { file: "src/Edit.test.tsx", before: null, after: code(15) },
        ],
        config,
      ),
    ).toEqual([]);
    expect(inventory([file, "src/Edit.test.tsx"], config, () => `${after}\n${code(14)}`)).toEqual([
      "src/Edit.tsx Edit 14",
    ]);
  });
});
