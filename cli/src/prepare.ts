import { createHash } from "node:crypto"
import { createReadStream, realpathSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { TextDecoder } from "node:util"
import {
  isDocument,
  isMatrix,
  isParametric,
  preRender,
  resolveParams,
  resolveStyle,
  renderSVG,
  provenance as buildProvenance,
  type PreRender,
  type Cell,
  type Param,
  type Provenance,
  type Variant,
} from "@elifba/sumi"
import { decodeVariant, withOverrides } from "@elifba/sumi/matrix"
import type { Patch } from "@elifba/sumi/audit"
import { Failure, detail } from "./error.js"
import { load, type Sources } from "./loader/index.js"
import { compareReplay, local, readJSON, variant } from "./variant.js"
import { numeric, type Options } from "./parse.js"

export async function readSVG(input: string, files: Sources): Promise<string> {
  let bytes: Buffer
  try {
    const path = input === "-" ? undefined : realpathSync(input)
    const stream = path ? createReadStream(path) : process.stdin
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of stream) {
      if (!Buffer.isBuffer(chunk) || (size += chunk.length) > 4_194_304)
        throw new Failure("invalid-input", "SVG input limit exceeded.")
      chunks.push(chunk)
    }
    bytes = Buffer.concat(chunks)
    if (path) files.set(path, createHash("sha256").update(bytes).digest("hex"))
  } catch (error) {
    if (error instanceof Failure) throw error
    throw new Failure("input-read-error", detail(error), 6)
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    throw new Failure("invalid-input", "Expected UTF-8 SVG input.")
  }
}

export async function reopen({
  input,
  params,
  style,
  profile,
}: Options): Promise<{ tree: PreRender; provenance: null; files: Sources }> {
  if (style || Object.keys(params).length || profile !== undefined)
    throw new Failure("invalid-input", "An SVG has no Params or Profiles.")
  const files: Sources = new Map()
  const xml = await readSVG(input, files)
  try {
    const { parse } = await import("@elifba/sumi/derender")
    return { tree: preRender(parse(xml)), provenance: null, files }
  } catch (error) {
    throw new Failure("invalid-input", detail(error))
  }
}

export function parseValue(
  field: Param | Cell["style"][string] | undefined,
  text: string,
  json = false,
): Param["default"] {
  if (json) return JSON.parse(text)
  switch (field?.kind) {
    case "color":
    case "text":
    case "font":
    case "enum":
      return text
    case "ratio":
      if (text.includes(":")) return text.split(":").map((part) => numeric(part.trim()))
      return JSON.parse(text)
    case "numbers":
    case "choices":
    case "margin":
    case "point":
    case "vector":
    case "rect":
    case "range":
    case "size":
      return JSON.parse(text)
    case "paper":
      return text.trimStart().startsWith("{")
        ? resolveParams({ paper: field }, { paper: JSON.parse(text) }).paper
        : text
    case "bool":
      return text === "true" || text === "false" ? text === "true" : text
    default: {
      const value = numeric(text)
      return Number.isNaN(value) ? text : value
    }
  }
}

type Selection = ReturnType<Cell["resolve"]>
export type Selected = { cell: Cell; files: Sources; signal: AbortSignal; selection: Selection }

function changes(schema: Cell["params"], overrides: Options["params"], json = false) {
  return Object.fromEntries(
    Object.entries(overrides).map(([key, text]) => [key, parseValue(schema[key], text, json)] as const),
  )
}

function styleEdits(fields: Cell["style"], options?: Options, previous?: Selection["style"]) {
  const updates = Object.entries(options?.style ?? {}).map(([key, value]) => [
    key,
    parseValue(fields[key], value, options?.jsonEdits),
  ])
  if (!previous && !updates.length) return undefined
  return resolveStyle(fields, { ...previous, ...Object.fromEntries(updates) })
}

export function select(cell: Cell, edits?: Options, saved?: Selection): Selection {
  const params = changes(cell.params, edits?.params ?? {}, edits?.jsonEdits)
  const style = styleEdits(cell.style, edits)
  return cell.resolve(
    {
      params,
      ...(style && { style }),
      ...(edits?.profile !== undefined && !edits.proof && { profile: edits.profile }),
    },
    saved,
  )
}

export type Prepared = {
  tree: PreRender & { svg: string }
  provenance: Provenance
  files: Sources
  selection: Selection
  schema: Cell["params"]
  styleSchema: Cell["style"]
  profiles: Cell["profiles"]
  checks: Cell["checks"]
  policy: Cell["policy"]
  saved?: Variant
  variant?: Variant
  revise: (patch: Patch) => Promise<Prepared>
}

export async function prepare(
  options: Options,
  sumiVersion: string,
  selected?: Selected,
  reference?: { cellId?: string; saved?: Variant; root?: string },
): Promise<Prepared> {
  const { input, output } = options
  const records: Sources = new Map()
  const saved = reference?.saved ?? (/\.json$/i.test(input) ? variant(readJSON(input, records)) : undefined)
  const path =
    saved && !reference?.root ? resolve(dirname(input), "matrix" in saved ? saved.matrix : saved.drawing) : input
  const files: Sources = selected?.files ?? new Map()
  const definition = selected ? undefined : await load(path, files, reference?.root)
  const entry = realpathSync(path)
  const id =
    saved && "matrix" in saved
      ? saved.variantId
      : (options.variantId ?? (isMatrix(definition) && !saved ? reference?.cellId : undefined))
  let cell = selected?.cell
  try {
    if (isMatrix(definition)) {
      if (!id) throw new TypeError("Select a Matrix cell with --variant ID.")
      cell = definition.expand().cells.find((candidate) => candidate.variantId === id)
      if (!cell && reference?.cellId && (!saved || reference.root))
        throw new Failure("missing-baseline", "Missing reference cell " + id + ".")
      if (!cell) throw new TypeError("Unknown Matrix cell " + id + ".")
    } else if (id !== undefined) throw new TypeError("Expected a Matrix.")
  } catch (error) {
    if (error instanceof Failure) throw error
    throw new Failure(saved && !reference?.root ? "replay-mismatch" : "invalid-input", detail(error))
  }
  let base = process.cwd()
  if (output && !options.fix) {
    try {
      base = realpathSync(dirname(output))
    } catch (error) {
      throw new Failure("output-error", detail(error), 6)
    }
  }

  async function build(edits?: Options, repair?: { before: Selection; patch: Patch }): Promise<Prepared> {
    const precision = edits?.precision ?? saved?.precision ?? 4
    let profile = edits?.profile ?? saved?.profile ?? null
    let rules = saved?.rules ?? {}
    let style: Selection["style"] = repair?.before.style ?? saved?.style ?? {}
    const overrides = edits?.params ?? {}
    let drawing: unknown = definition
    let params: Readonly<Record<string, Param["default"]>> = {}
    try {
      if (cell) {
        const previous = saved && {
          params: saved.params,
          profile: saved.profile,
          style: saved.style,
          rules: saved.rules,
        }
        const selection = repair
          ? cell.resolve(repair.patch, repair.before)
          : (selected?.selection ?? select(cell, edits, previous))
        ;({ params, profile, style, rules } = selection)
        drawing = cell.render(selection)
      } else {
        if (repair) {
          const { before, patch } = repair
          profile = patch.profile === undefined ? before.profile : patch.profile
          const merged = { ...before.rules }
          for (const [selector, block] of Object.entries(patch.rules ?? {}))
            merged[selector] = { ...merged[selector], ...block }
          rules = merged
          if (patch.style) style = { ...style, ...patch.style }
        }
        if (isParametric(definition)) {
          if (saved && Object.keys(saved.params).length !== Object.keys(definition.params).length)
            throw new TypeError("Expected all saved Params.")
          params = resolveParams(
            definition.params,
            repair
              ? { ...repair.before.params, ...repair.patch.params }
              : { ...saved?.params, ...changes(definition.params, overrides, edits?.jsonEdits) },
          )
          style = repair
            ? resolveStyle(definition.style, style)
            : (styleEdits(definition.style, edits, Object.keys(style).length ? style : undefined) ?? {})
          drawing = definition(params, {
            ...(profile !== null && { profile }),
            ...(Object.keys(style).length && { style }),
          })
        } else if (
          Object.keys(style).length ||
          edits?.style ||
          profile !== null ||
          Object.keys(overrides).length ||
          Object.keys(saved?.params ?? {}).length ||
          Object.keys(repair?.patch.params ?? {}).length
        )
          throw new TypeError("This Drawing has no Params or Profiles.")
        if (isDocument(drawing)) drawing = withOverrides(drawing, rules)
      }
    } catch (error) {
      throw new Failure("invalid-input", detail(error))
    }
    if (!isDocument(drawing)) throw new Failure("invalid-input", "Expected an SVG Drawing.")
    try {
      const tree = renderSVG(drawing, { precision })
      const sources = new Map(Array.from(files, ([file, digest]) => [local(dirname(entry), file), digest]))
      const selection = { params, profile, style, rules }
      const provenance = {
        ...(cell
          ? { matrix: local(base, entry), variantId: cell.variantId, renderOrderIndex: cell.renderOrderIndex }
          : { drawing: local(base, entry) }),
        ...(await buildProvenance(tree, selection, { sources, ...(cell && { variantId: cell.variantId }) })),
        sumiVersion,
      }
      const repaired =
        repair &&
        decodeVariant({
          schemaVersion: "sumi.variant/1",
          precision,
          ...selection,
          provenance,
          ...("matrix" in provenance
            ? { matrix: provenance.matrix, variantId: provenance.variantId }
            : { drawing: provenance.drawing }),
        })
      return {
        tree,
        provenance,
        ...(repaired && { variant: repaired }),
        ...(saved && { saved }),
        files: saved ? new Map([...files, ...records]) : files,
        selection,
        schema: cell?.params ?? (isParametric(definition) ? definition.params : {}),
        styleSchema: cell?.style ?? (isParametric(definition) ? definition.style : {}),
        profiles: cell?.profiles ?? (isParametric(definition) ? definition.profiles : {}),
        revise: (patch) => build(edits, { before: selection, patch }),
        policy: cell?.policy,
        checks: cell?.checks ?? (isParametric(definition) ? definition.checks : []),
      }
    } catch (error) {
      if (error instanceof Failure) throw error
      throw new Failure("validation-error", detail(error))
    }
  }

  if (saved && !reference?.root) {
    const original = await build().catch((error: unknown) => {
      throw new Failure("replay-mismatch", detail(error))
    })
    compareReplay(saved.provenance, original.provenance)
    if (
      options.profile === undefined &&
      !Object.keys(options.params).length &&
      !options.style &&
      (options.precision === undefined || options.precision === saved.precision)
    )
      return original
  }
  const result = await build(options)
  selected?.signal.throwIfAborted()
  return result
}
