import { basename } from "node:path"
import {
  Scene,
  isMatrix,
  isParametric,
  recoverSpacing,
  resolveParams,
  resolveStyle,
  type Param,
  type StyleValues,
} from "@elifba/sumi"
import { hash } from "@elifba/sumi/scene"
import { traceOccurrence } from "#measure"
import { load, type Sources } from "../../loader/index.js"
import { decodeBaseline } from "../../baseline.js"
import { analyze, assessment } from "./trial.js"
import { parseValue, prepare, reopen, type Prepared, type Selected } from "../../prepare.js"
import { detail, Failure } from "../../error.js"
import { install, response } from "../../output.js"
import { numeric, type Options } from "../../parse.js"

async function loadDoc(): Promise<typeof import("./preamble.js")> {
  try {
    return await import("./preamble.js")
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ERR_MODULE_NOT_FOUND")
      throw new Failure(
        "backend-unavailable",
        "Optional dependency '@babel/parser' is required to inspect module preambles. Run npm run setup or install @babel/parser.",
        6,
      )
    throw error
  }
}

function unresolved(nodes: Scene["nodes"]) {
  return nodes.filter((node) => Object.values(node.boundsKind).includes("unknown")).map((node) => node.stableKey)
}

function anchors(nodes: Scene["nodes"]) {
  const result: (string | { first: string; last: string; count: number })[] = []
  let previous: string | undefined
  for (const { id, stableKey } of nodes) {
    if (!id) continue
    const match = /^(.*-)(0|[1-9]\d*)(_.*)?$/.exec(stableKey)
    const index = Number(match?.[2])
    if (match && Number.isSafeInteger(index) && previous === match[1] + String(index - 1) + (match[3] ?? "")) {
      const prior = result.at(-1)
      if (typeof prior === "string") result[result.length - 1] = { first: prior, last: stableKey, count: 2 }
      else if (prior) {
        prior.last = stableKey
        prior.count++
      }
    } else result.push(stableKey)
    previous = stableKey
  }
  return result
}

function isStylePreset(value: unknown): value is StyleValues {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  return Object.values(value).every(
    (entry) => typeof entry === "string" || typeof entry === "number" || typeof entry === "boolean",
  )
}

function inspectInputs(source: Prepared | undefined, scene: Scene) {
  const activeProfile = source?.selection.profile ?? null
  const rawPreset = activeProfile !== null && source ? source.profiles[activeProfile] : undefined
  const presetStyle = isStylePreset(rawPreset) ? rawPreset : undefined
  const effectiveStyle =
    source && Object.keys(source.styleSchema).length
      ? resolveStyle(source.styleSchema, { ...presetStyle, ...source.selection.style })
      : {}
  return {
    unit: "mm",
    params: Object.fromEntries(
      Object.entries(source?.schema ?? {}).map(([key, declaration]) => [
        key,
        { declaration, value: source?.selection.params[key] },
      ]),
    ),
    style: Object.fromEntries(
      Object.entries(source?.styleSchema ?? {}).map(([key, declaration]) => [
        key,
        { declaration, value: effectiveStyle[key] ?? declaration.default },
      ]),
    ),
    profile: activeProfile,
    profiles: Object.keys(source?.profiles ?? {}),
    rules: source?.selection.rules ?? {},
    handles: scene.handles.map(({ id, point, label, guide, vary }) => ({
      id,
      point,
      ...(label !== undefined && { label }),
      ...(guide && { guide }),
      mode: vary ? "vary" : "solve",
      ...(vary && { vary }),
    })),
  }
}

function trace(scene: Scene, selector: string, source?: Prepared) {
  let found = traceOccurrence(scene, selector)
  if (!found) {
    const selected = scene.select(selector)
    if (selected.length !== 1) throw new RangeError("Select exactly one occurrence to trace.")
    const target = selected[0]
    found = target ? traceOccurrence(scene, target.stableKey) : undefined
  }
  if (!found) throw new RangeError("Missing occurrence.")
  const { node, ancestors } = found
  const key = node.strokeWidthParam
  const binding =
    key && source && Object.hasOwn(source.schema, key)
      ? { param: key, declaration: source.schema[key], value: source.selection.params[key] }
      : undefined
  return { node, ancestors, binding }
}

function queryScene(scene: Scene, query: string, source?: Prepared): unknown {
  if (query.trimStart().startsWith("{")) return scene.inspectPath(JSON.parse(query))
  const call = /^([a-z]+)\(([^()]*)\)$/.exec(query)
  if (!call) return scene.select(query)
  const args = call[2]?.split(",").map((token) => token.trim()) ?? []
  const [selector, second, third] = args
  if (!selector || args.length > 3 || args.includes("")) throw new TypeError("Invalid predicate arguments.")
  switch (call[1]) {
    case "trace":
      if (!second) return trace(scene, selector, source)
      break
    case "anchors":
      if (!second)
        return scene
          .subtree(selector)
          .filter((node) => node.id)
          .map((node) => node.stableKey)
      break
    case "nodes":
      if (!second) return scene.subtree(selector)
      break
    case "unresolved":
      if (!second) return unresolved(scene.subtree(selector))
      break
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
      if ((second === "x" || second === "y") && (third === undefined || Number.isFinite(numeric(third))))
        return scene.aligned(selector, second, third === undefined ? undefined : Number(third))
      break
    case "recover":
      if ((second === "x" || second === "y") && third === undefined) {
        const { axis, span, pitch, members } = recoverSpacing({ scene, selector }, second)
        return { unit: "mm", axis, span, pitch, members }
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

export async function inspect(options: Options, sumiVersion: string, selected?: Selected): Promise<object> {
  const { query = "brief", overwrite } = options
  const output = selected ? undefined : options.output
  function report(result: unknown, sources: Sources) {
    const payload = { result }
    if (output) install(output, JSON.stringify(response("inspect", payload)) + "\n", overwrite, sources)
    return payload
  }
  if (query === "preamble") {
    const files: Sources = new Map()
    const { preamble } = await loadDoc()
    return report(preamble(options.input, files), files)
  }
  if (query === "excluded") {
    const files: Sources = new Map()
    const definition = await load(options.input, files)
    try {
      if (isMatrix(definition)) {
        const expansion = definition.expand()
        const schemas: Record<string, Param> = Object.create(null)
        for (const cell of expansion.cells) {
          for (const [key, field] of Object.entries(cell.params)) {
            if (!Object.hasOwn(schemas, key)) schemas[key] = field
          }
        }
        const filter: Record<string, Param["default"] | null> = {}
        for (const [key, raw] of Object.entries(options.params)) {
          const field = schemas[key]
          if (!field && !Object.hasOwn(expansion.axes, key) && key !== "drawing" && key !== "part")
            throw new Failure("invalid-input", `Unknown Matrix field ${key}.`)
          const parsed = key === "drawing" || key === "part" ? raw : parseValue(field, raw, options.jsonEdits)
          if (field && expansion.cells.every((cell) => Object.hasOwn(cell.params, key)))
            resolveParams({ [key]: field }, { [key]: parsed })
          filter[key] = parsed
        }
        const requestedProfile = options.profile
        if (requestedProfile !== undefined) {
          if (!expansion.cells.some((cell) => Object.hasOwn(cell.profiles, requestedProfile)))
            throw new Failure("invalid-input", `Unknown Profile ${requestedProfile}.`)
          filter.profile = requestedProfile
        }
        const excluded = expansion.explain(filter)
        return report(
          Object.keys(filter).length
            ? { included: expansion.matching(filter).map((cell) => cell.variantId), excluded }
            : { excluded },
          files,
        )
      }
      if (isParametric(definition)) {
        if (options.profile !== undefined && !Object.hasOwn(definition.profiles, options.profile))
          throw new Failure("invalid-input", `Unknown Profile ${options.profile}.`)
        const overrides = Object.fromEntries(
          Object.entries(options.params).map(([key, raw]) => [
            key,
            parseValue(definition.params[key], raw, options.jsonEdits),
          ]),
        )
        const params = resolveParams(definition.params, overrides)
        const raw = definition.exclude?.(params)
        if (raw === false || raw === undefined) return report({ params, excluded: false }, files)
        if (raw === true) return report({ params, excluded: true, reason: "Excluded Drawing inputs." }, files)
        if (typeof raw === "string") {
          const reason = raw.trim()
          if (!reason) throw new Failure("invalid-input", "Exclusion reason cannot be empty.")
          return report({ params, excluded: true, reason }, files)
        }
        throw new Failure("invalid-input", "Expected a boolean or string from exclude.")
      }
      throw new Failure("invalid-input", "Expected a parametric Drawing or Matrix.")
    } catch (error) {
      if (error instanceof Failure) throw error
      throw new Failure("invalid-input", detail(error))
    }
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
  if (/^(?:sensitivity|scan)\(/.test(query)) {
    if (/\.svg$/i.test(options.input)) throw new Failure("invalid-query", "Expected a parametric Drawing.")
    const source = await prepare(options, sumiVersion, selected)
    try {
      return report(await analyze(source, query, selected?.signal), source.files)
    } catch (error) {
      if (error instanceof Failure) throw error
      throw new Failure("invalid-query", detail(error))
    }
  }
  const input = /\.svg$/i.test(options.input) ? await reopen(options) : await prepare(options, sumiVersion, selected)
  const { tree, provenance, files } = input
  const source = "selection" in input ? input : undefined
  const scene = Scene(tree)
  if (query === "doc" || query.startsWith("doc(")) {
    try {
      const key = query === "doc" ? undefined : /^doc\((.+)\)$/.exec(query)?.[1]
      if (query !== "doc" && !key) throw new TypeError("Expected a documentation target.")
      const entries = scene.doc(key)
      const modules = source ? (await loadDoc()).preambles(files) : []
      return report({ modules, entries }, files)
    } catch (error) {
      if (error instanceof Failure) throw error
      throw new Failure("invalid-query", detail(error))
    }
  }
  const sourceSha256 = async () =>
    provenance?.sourceSha256 ?? (await hash(Array.from(files, ([file, digest]) => [basename(file), digest])))
  if (query === "snapshot") {
    const fingerprints = provenance ?? { sourceSha256: await sourceSha256() }
    try {
      const snapshot = scene.snapshot(fingerprints)
      if (!output) return { snapshot, provenance }
      const data = decodeBaseline({ schemaVersion: "sumi.baseline/1", snapshot, provenance })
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
      case "inputs":
        result = inspectInputs(source, scene)
        break
      case "findings":
        result = assessment(source, scene)
        break
      case "unresolved":
        result = unresolved(nodes)
        break
      case "nodes":
        result = nodes
        break
      case "anchors":
        result = anchors(nodes)
        break
      case "brief": {
        const { unit, origin, trim, inner, bleed } = canvas
        const { findings, uncertifiedChecks } = assessment(source, scene)
        result = {
          input: options.input,
          ...(provenance && "matrix" in provenance && { variantId: provenance.variantId }),
          sourceSha256: await sourceSha256(),
          inputsSha256: provenance?.inputsSha256,
          canvas: { unit, scale: canvas.scale, origin, trim, inner, bleed },
          nodes: nodes.length,
          anchors: nodes.filter((n) => n.id).length,
          boundsKind: nodes[0]?.boundsKind,
          unresolved: unresolved(nodes).length,
          inputs: {
            params: Object.keys(source?.schema ?? {}).length,
            style: Object.keys(source?.styleSchema ?? {}).length,
            profiles: Object.keys(source?.profiles ?? {}).length,
            handles: scene.handles.length,
          },
          findings: {
            total: findings.length,
            failed: findings.filter((f) => f.status === "fail").length,
            unresolved: findings.filter((f) => f.status === "needs-dom").length,
            uncertified: uncertifiedChecks?.length ?? 0,
          },
        }
        break
      }
      default:
        result = queryScene(scene, query, source)
    }
  } catch (error) {
    if (error instanceof Failure) throw error
    throw new Failure("invalid-query", detail(error))
  }
  return report(result, files)
}
