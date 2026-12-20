import { basename } from "node:path"
import { hash, inspectScene, isMatrix, recoverSpacing, type Scene } from "moyo"
import { load, type Sources } from "../loader/resolve.js"
import { decodeBaseline } from "../baseline.js"
import { analyze } from "./analysis.js"
import { prepare, type Selected } from "./render.js"
import { detail, Failure } from "../error.js"
import { install, response } from "../output.js"
import type { Options } from "../parse.js"

function queryScene(scene: Scene, query: string): unknown {
  const call = /^([a-z]+)\(([^()]*)\)$/.exec(query)
  if (!call) return scene.select(query)
  const args = call[2]?.split(",").map((token) => token.trim()) ?? []
  const [selector, second, third] = args
  if (!selector || args.length > 3 || args.includes("")) throw new TypeError("Invalid predicate arguments.")
  switch (call[1]) {
    case "distance":
      if (second && (third === undefined || third === "centerline" || third === "ink"))
        return scene.distance(selector, second, third)
      break
    case "contains":
      if (second && third === undefined) return scene.contains(selector, second)
      break
    case "occluded":
      if (third === undefined) return scene.occluded(selector, second)
      break
    case "overlaps":
      if (third === undefined) return scene.overlaps(selector, second)
      break
    case "pitch":
      if (third === undefined && (second === undefined || second === "centerline" || second === "ink"))
        return scene.pitch(selector, second)
      break
    case "aligned":
      if (
        (second === "x" || second === "y") &&
        (third === undefined || /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(third))
      )
        return scene.aligned(selector, second, third === undefined ? undefined : Number(third))
      break
    case "recover":
      if ((second === "x" || second === "y") && third === undefined) {
        const { axis, spanMm, pitchMm, members } = recoverSpacing({ scene, selector }, second)
        return { axis, spanMm, pitchMm, members }
      }
      break
    case "spacing":
      if ((second === "x" || second === "y") && third === undefined) return scene.spacing(selector, second)
      break
    case "clearance":
      if (
        (second === undefined || second === "trim" || second === "inner" || second === "bleed") &&
        (third === undefined || third === "centerline" || third === "ink")
      )
        return scene.clearance(selector, second, third)
  }
  throw new TypeError("Invalid predicate or arguments.")
}

export async function inspect(options: Options, moyoVersion: string, selected?: Selected): Promise<object> {
  const { query = "brief", overwrite } = options
  const output = selected ? undefined : options.output
  function report(result: unknown, sources: Sources) {
    const payload = { result }
    if (output) install(output, JSON.stringify(response("inspect", payload)) + "\n", overwrite, sources)
    return payload
  }
  if (query === "matrix") {
    const files: Sources = new Map()
    const definition = await load(options.input, files)
    if (!isMatrix(definition)) throw new Failure("invalid-input", "Expected a Matrix.")
    try {
      const { cells, ...metadata } = definition.expand()
      const result = {
        ...metadata,
        cells: cells.map(({ variantId, renderOrderIndex, row }) => ({ variantId, renderOrderIndex, row })),
      }
      return report(result, files)
    } catch (error) {
      if (error instanceof Failure) throw error
      throw new Failure("invalid-input", detail(error))
    }
  }
  if (/^(?:sensitivity|sweep)\(/.test(query)) {
    if (/\.svg$/i.test(options.input)) throw new Failure("invalid-query", "Expected a parametric Drawing.")
    const source = await prepare(options, moyoVersion, selected)
    try {
      return report(await analyze(source, query, selected?.signal), source.files)
    } catch (error) {
      if (error instanceof Failure) throw error
      throw new Failure("invalid-query", detail(error))
    }
  }
  const { tree, provenance, files } = /\.svg$/i.test(options.input)
    ? await (await import("./derender.js")).reopen(options)
    : await prepare(options, moyoVersion, selected)
  const scene = inspectScene(tree)
  if (query === "snapshot") {
    const fingerprints = provenance ?? {
      sourceSha256: await hash(Array.from(files, ([file, digest]) => [basename(file), digest])),
    }
    try {
      const snapshot = scene.snapshot(fingerprints)
      if (!output) return { snapshot, provenance }
      const data = decodeBaseline({ schemaVersion: "moyo.baseline/1", snapshot, provenance })
      const json = JSON.stringify(data) + "\n"
      install(output, json, overwrite, files)
      return { output, bytes: Buffer.byteLength(json) }
    } catch (error) {
      if (error instanceof Failure) throw error
      throw new Failure("invalid-input", detail(error))
    }
  }
  const { canvas, nodes } = scene
  let result: unknown
  try {
    switch (query) {
      case "inventory":
        result = scene.inventory()
        break
      case "meta":
        result = { canvas, provenance }
        break
      case "nodes":
        result = nodes
        break
      case "anchors":
        result = nodes.filter((n) => n.id).map((n) => n.stableKey)
        break
      case "brief": {
        const { unit, origin, trim, inner, bleed } = canvas
        result = {
          canvas: { unit, scale: canvas.scale, origin, trim, inner, bleed },
          nodes: nodes.length,
          anchors: nodes.filter((n) => n.id).length,
          bboxKind: nodes[0]?.bboxKind,
          unresolved: nodes.filter((n) => n.bboxKind.geometry === "unknown").map((n) => n.stableKey),
        }
        break
      }
      default:
        result = queryScene(scene, query)
    }
  } catch (error) {
    throw new Failure("invalid-query", detail(error))
  }
  return report(result, files)
}
