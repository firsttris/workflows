import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  type ParamPattern,
  type PropertyKey,
  parseSync,
  type TSSignature,
  type TSType,
  Visitor,
} from "oxc-parser";
import { diskFiles, type PropsConfig, projectFiles, readList, selects, writeList } from "./config.ts";
import type { Change, Hint } from "./function-length.ts";

type Read = (file: string) => string | null;
type Keys = (seen: Set<string>) => string[];
const keyName = (key: PropertyKey) =>
  key.type === "Identifier" ? [key.name] : key.type === "Literal" ? [String(key.value)] : [];

const members = (body: TSSignature[]) =>
  body.flatMap((m) =>
    (m.type === "TSPropertySignature" || m.type === "TSMethodSignature") && !m.computed ? keyName(m.key) : [],
  );

// Follow local type declarations and explicitly named relative imports. No type checker or project code runs.
function inspect(file: string, source: string, read: Read) {
  const types = new Map<string, Keys>();
  const components = new Map<string, ParamPattern>();
  function resolve(name: string, seen: Set<string>): string[] {
    const id = `${file}#${name}`;
    if (seen.has(id)) return [];
    return types.get(name)?.(new Set(seen).add(id)) ?? [];
  }
  function keys(type: TSType | undefined, seen: Set<string>): string[] {
    if (type?.type === "TSTypeLiteral") return members(type.members);
    if (type?.type === "TSIntersectionType") return type.types.flatMap((part) => keys(part, seen));
    if (type?.type === "TSTypeReference" && type.typeName.type === "Identifier")
      return resolve(type.typeName.name, seen);
    return [];
  }
  function add(name: string | undefined, params: ParamPattern[]) {
    if (name && /^\p{Lu}/u.test(name) && params.length === 1 && params[0]) components.set(name, params[0]);
  }
  new Visitor({
    ImportDeclaration(node) {
      if (!node.source.value.startsWith(".")) return;
      const path = join(dirname(file), node.source.value);
      if (path.startsWith("../") || !/\.[jt]sx?$/.test(path)) return;
      for (const spec of node.specifiers) {
        if (spec.type !== "ImportSpecifier" || spec.imported.type !== "Identifier") continue;
        const name = spec.imported.name;
        types.set(spec.local.name, (seen) => {
          const code = read(path);
          return code === null ? [] : inspect(path, code, read).resolve(name, seen);
        });
      }
    },
    TSTypeAliasDeclaration(node) {
      types.set(node.id.name, (seen) => keys(node.typeAnnotation, seen));
    },
    TSInterfaceDeclaration(node) {
      types.set(node.id.name, (seen) => [
        ...members(node.body.body),
        ...node.extends.flatMap(({ expression }) =>
          expression.type === "Identifier" ? resolve(expression.name, seen) : [],
        ),
      ]);
    },
    FunctionDeclaration(node) {
      add(node.id?.name, node.params);
    },
    VariableDeclarator({ id, init }) {
      if (
        id.type === "Identifier" &&
        (init?.type === "ArrowFunctionExpression" || init?.type === "FunctionExpression")
      )
        add(id.name, init.params);
    },
  }).visit(parseSync(file, source).program);
  return { components, keys, resolve };
}

/** Count top-level keys, including optional props. A renamed or nested binding still takes one prop. */
export function componentProps(file: string, source: string, read: Read = () => null): Map<string, number> {
  const { components, keys } = inspect(file, source, read);
  const counts = new Map<string, number>();
  for (const [name, param] of components) {
    const binding = param.type === "AssignmentPattern" ? param.left : param;
    if (binding.type !== "ObjectPattern" && binding.type !== "Identifier") continue;
    const declared = keys(binding.typeAnnotation?.typeAnnotation, new Set());
    const used =
      binding.type === "ObjectPattern"
        ? binding.properties.flatMap((p) => (p.type === "Property" && !p.computed ? keyName(p.key) : []))
        : [];
    counts.set(name, new Set([...declared, ...used]).size);
  }
  return counts;
}

const selected = (file: string, config: PropsConfig) =>
  /\.[jt]sx$/.test(file) && selects(file, config.include, config.exclude);

export function propHints(
  changes: (Change & { beforeFile?: string })[],
  config: PropsConfig,
  base?: Read,
  head?: Read,
): Hint[] {
  return changes
    .filter(({ file }) => selected(file, config))
    .flatMap(({ file, beforeFile = file, before, after }) => {
      const old = before === null ? new Map<string, number>() : componentProps(beforeFile, before, base);
      return [...componentProps(file, after, head)].flatMap(([name, count]) => {
        const was = old.get(name);
        if (config.ignore.includes(name) || count <= config.max || count <= (was ?? 0)) return [];
        const change = was === undefined ? `is new with ${count}` : `grows from ${was} to ${count}`;
        return [
          {
            file,
            message: `component "${name}" ${change} props (limit ${config.max}). Can related props be grouped?`,
          },
        ];
      });
    });
}

/** The inventory records existing cases. It never suppresses a hint when a listed component grows. */
export function inventory(files: string[], config: PropsConfig, read: Read): string[] {
  return files
    .filter((file) => selected(file, config))
    .flatMap((file) =>
      [...componentProps(file, read(file) ?? "", read)]
        .filter(([name, count]) => !config.ignore.includes(name) && count > config.max)
        .map(([name, count]) => `${file} ${name} ${count}`),
    )
    .sort();
}

export function runProps(config: PropsConfig, mode: "init" | "clean" | "check") {
  const files = config.files === "disk" ? diskFiles(config.include) : projectFiles();
  const known = new Set(files);
  const now = inventory(files, config, (file) => (known.has(file) ? readFileSync(file, "utf8") : null));
  if (mode === "check") {
    for (const line of now) console.log(line);
    return;
  }
  const counts = new Map(
    now.map((line) => {
      const cut = line.lastIndexOf(" ");
      return [line.slice(0, cut), Number(line.slice(cut + 1))] as const;
    }),
  );
  const kept = readList(config.allowlist).flatMap((line) => {
    const cut = line.lastIndexOf(" ");
    const key = line.slice(0, cut);
    const count = counts.get(key);
    return count === undefined ? [] : [`${key} ${Math.min(count, Number(line.slice(cut + 1)))}`];
  });
  writeList(
    config.allowlist,
    "Existing components above the props limit (file, component, count). Refresh with checks props --clean.",
    mode === "init" ? now : kept,
  );
}
