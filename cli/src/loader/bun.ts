import { dirname, extname, resolve as absolute } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as moyo from "moyo";
import * as runtime from "moyo/jsx-runtime";
import * as dev from "moyo/jsx-dev-runtime";
import * as core from "moyo/core";
import * as geometry from "moyo/geometry";
import * as matrix from "moyo/matrix";
import * as canvas from "moyo/canvas";
import * as component from "moyo/component";
import * as derender from "moyo/derender";
import * as extension from "moyo/extension";
import * as scene from "moyo/scene";
import * as wire from "moyo/wire";
import { resolve, source, type Sources } from "./resolve.js";

type Builder = {
  module(name: string, load: () => { loader: "object"; exports: object }): void;
  onResolve(
    options: { filter: RegExp },
    load: (args: { path: string; importer: string }) => { path: string } | undefined,
  ): void;
  onLoad(
    options: { filter: RegExp },
    load: (args: { path: string }) => { loader: "tsx" | "ts" | "js"; contents: string } | undefined,
  ): void;
};
declare const Bun: { plugin(options: { name: string; setup: (builder: Builder) => void }): void };

const modules = {
  moyo,
  "moyo/jsx-runtime": runtime,
  "moyo/jsx-dev-runtime": dev,
  "moyo/core": core,
  "moyo/geometry": geometry,
  "moyo/matrix": matrix,
  "moyo/canvas": canvas,
  "moyo/component": component,
  "moyo/derender": derender,
  "moyo/extension": extension,
  "moyo/scene": scene,
  "moyo/wire": wire,
};

export async function drawing(entry: string, files: Sources): Promise<unknown> {
  const locals = new Set([entry]);
  Bun.plugin({
    name: "moyo",
    setup(build) {
      for (const [name, exports] of Object.entries(modules)) build.module(name, () => ({ loader: "object", exports }));
      build.onResolve({ filter: /^(?:\.\.?\/|\/|file:)/ }, ({ path, importer }) => {
        if (!locals.has(importer)) return;
        const file = resolve(path.startsWith("file:") ? fileURLToPath(path) : absolute(dirname(importer), path));
        locals.add(file);
        return { path: file };
      });
      build.onLoad({ filter: /.*/ }, ({ path }) => {
        if (!locals.has(path)) return;
        const code = source(path, files);
        const ext = extname(path).toLowerCase();
        if (ext === ".ts") return { loader: "ts", contents: code };
        if (ext === ".js" || ext === ".mjs") return { loader: "js", contents: code };
        if (ext && ext !== ".tsx") return;
        return { loader: "tsx", contents: "/** @jsxImportSource moyo */" + code.replace(/^#![^\n]*/, "") };
      });
    },
  });
  return (await import(pathToFileURL(entry).href)).default;
}
