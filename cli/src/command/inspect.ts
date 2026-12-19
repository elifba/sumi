import { inspectScene } from "moyo";
import { prepare } from "./render.js";
import { detail, Failure } from "../error.js";
import { install, response } from "../output.js";
import type { Options } from "../parse.js";

export async function inspect(options: Options, moyoVersion: string): Promise<object> {
  const { tree, provenance, files } = /\.svg$/i.test(options.input)
    ? await (await import("./derender.js")).reopen(options)
    : await prepare(options, moyoVersion);
  const { query = "brief", output, overwrite } = options;
  const scene = inspectScene(tree);
  const { canvas, nodes } = scene;
  let result: unknown;
  try {
    switch (query) {
      case "meta":
        result = { canvas, provenance };
        break;
      case "nodes":
        result = nodes;
        break;
      case "anchors":
        result = nodes.filter((n) => n.id).map((n) => n.stableKey);
        break;
      case "brief": {
        const { unit, origin, trim, inner, bleed } = canvas;
        result = {
          canvas: { unit, origin, trim, inner, bleed },
          nodes: nodes.length,
          anchors: nodes.filter((n) => n.id).length,
          bboxKind: nodes[0]?.bboxKind,
          unresolved: nodes.filter((n) => n.bboxKind.geometry === "unknown").map((n) => n.stableKey),
        };
        break;
      }
      default: {
        const call = /^pitch\(\s*([^,\s()]+)\s*(?:,\s*(centerline|ink)\s*)?\)$/.exec(query);
        result = call?.[1] ? scene.pitch(call[1], call[2] === "ink" ? "ink" : "centerline") : scene.select(query);
      }
    }
  } catch (error) {
    throw new Failure("invalid-query", detail(error));
  }
  const payload = { result };
  if (output) install(output, JSON.stringify(response("inspect", payload)) + "\n", overwrite, files);
  return payload;
}
