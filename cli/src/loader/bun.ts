import { dirname, extname, resolve as absolute } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as moyo from "moyo";
import * as runtime from "moyo/jsx-runtime";
import * as dev from "moyo/jsx-dev-runtime";
import * as core from "moyo/core";
import * as geometry from "moyo/geometry";
import * as matrix from "moyo/matrix";
import * as audit from "moyo/audit";
import * as canvas from "moyo/canvas";
import * as component from "moyo/component";
import * as derender from "moyo/derender";
import * as extension from "moyo/extension";
import * as scene from "moyo/scene";
import * as output from "moyo/export";
import * as wire from "moyo/wire";
import { dependency, source, type Sources } from "./resolve.js";

type Builder = {
  module(name: string, load: () => { loader: "object"; exports: object } | { loader: "tsx"; contents: string }): void;
  onResolve(
    options: { filter: RegExp },
    load: (args: { path: string; importer: string }) => { path: string } | undefined,
  ): void;
  onLoad(
    options: { filter: RegExp },
    load: (args: { path: string }) => { loader: "tsx" | "ts" | "js" | "json"; contents: string } | undefined,
  ): void;
};
type Loader = "ts" | "tsx";
declare const Bun: {
  plugin(options: { name: string; setup: (builder: Builder) => void }): void;
  Transpiler: new (options: {
    loader: Loader;
    define: Record<string, string>;
    tsconfig: { compilerOptions: { jsx: "react" } };
  }) => { transformSync(code: string): string };
};

function imports(code: string, loader: Loader): string {
  // Use Bun's scope analysis only. The plugin still compiles the original automatic JSX, including spread-before-key.
  let marker = "__moyo$";
  while (code.includes(marker)) marker += "$";
  const define = Object.fromEntries(moyo.prelude.map((name) => [name, marker + name + "$"]));
  const probe = new Bun.Transpiler({ loader, define, tsconfig: { compilerOptions: { jsx: "react" } } });
  const result = probe.transformSync(code);
  const names = moyo.prelude.filter((name) => result.includes(marker + name + "$"));
  return names.length ? code + "\nimport { " + names.join(", ") + ' } from "moyo";' : code;
}

function tsx(code: string) {
  return {
    loader: "tsx" as const,
    contents: "/** @jsxImportSource moyo */" + imports(code.replace(/^#![^\n]*/, ""), "tsx"),
  };
}

const modules = {
  moyo,
  "moyo/jsx-runtime": runtime,
  "moyo/jsx-dev-runtime": dev,
  "moyo/core": core,
  "moyo/geometry": geometry,
  "moyo/matrix": matrix,
  "moyo/audit": audit,
  "moyo/canvas": canvas,
  "moyo/component": component,
  "moyo/derender": derender,
  "moyo/extension": extension,
  "moyo/scene": scene,
  "moyo/export": output,
  "moyo/wire": wire,
};

// Bun keeps hooks for the lifetime of the process. Each entry owns its source fingerprints.
const locals = new Map<string, Sources>();
Bun.plugin({
  name: "moyo",
  setup(build) {
    for (const [name, exports] of Object.entries(modules)) build.module(name, () => ({ loader: "object", exports }));
    build.onResolve({ filter: /^(?:\.\.?\/|\/|file:)/ }, ({ path, importer }) => {
      const files = locals.get(importer);
      if (!files) return;
      const file = dependency(
        importer,
        path.startsWith("file:") ? fileURLToPath(path) : absolute(dirname(importer), path),
      );
      locals.set(file, files);
      return { path: file };
    });
    build.onLoad({ filter: /.*/ }, ({ path }) => {
      const files = locals.get(path);
      if (!files) return;
      const code = source(path, files);
      const ext = extname(path).toLowerCase();
      if (ext === ".ts") return { loader: "ts", contents: imports(code, "ts") };
      if (ext === ".js" || ext === ".mjs") return { loader: "js", contents: code };
      if (ext === ".json") return { loader: "json", contents: code };
      if (ext === ".tsx") return tsx(code);
    });
  },
});
export async function drawing(entry: string, files: Sources): Promise<unknown> {
  // Bun skips file hooks on extensionless paths under directories such as v1.2.
  if (!extname(entry) && !locals.has(entry)) {
    Bun.plugin({
      name: "shebang",
      setup(build) {
        build.module(entry, () => tsx(source(entry, files)));
      },
    });
  }
  locals.set(entry, files);
  return (await import(pathToFileURL(entry).href)).default;
}
