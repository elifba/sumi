import { realpathSync } from "node:fs"
import { dirname, resolve } from "node:path"
import {
  isSVGDocument,
  isMatrix,
  isParametric,
  parameters,
  styleEdits,
  renderSVG,
  withOverrides,
  evidence,
  type PreRender,
  type Cell,
  type Param,
  type Provenance,
  type Variant,
  decodeVariant,
} from "@roktas/sumi"
import type { Patch } from "@roktas/sumi/audit"
import { Failure, detail } from "./error.js"
import { load, type Sources } from "./loader/index.js"
import { compareReplay, local, readJSON, variant } from "./variant.js"
import { numeric, type Options } from "./parse.js"

function parseValue(
  field: Param | Cell["appearance"][string] | undefined,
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
    case "list":
    case "choices":
    case "margin":
    case "point":
    case "vector":
    case "rect":
    case "range":
    case "size":
      return JSON.parse(text)
    case "paper":
      return text.trimStart().startsWith("{") ? parameters({ paper: field }, { paper: JSON.parse(text) }).paper : text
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

function changes(schema: Cell["schema"], overrides: Options["params"], json = false) {
  return Object.fromEntries(
    Object.entries(overrides).map(([key, text]) => [key, parseValue(schema[key], text, json)] as const),
  )
}

function namedEdits(fields: Cell["appearance"], options?: Options, previous?: Selection["named"]) {
  const updates = Object.entries(options?.style ?? {}).map(([key, value]) => [
    key,
    parseValue(fields[key], value, options?.jsonEdits),
  ])
  if (!previous && !updates.length) return undefined
  return styleEdits(fields, { ...previous, ...Object.fromEntries(updates) })
}

export function select(cell: Cell, edits?: Options, saved?: Selection): Selection {
  const params = changes(cell.schema, edits?.params ?? {}, edits?.jsonEdits)
  const named = namedEdits(cell.appearance, edits)
  return cell.resolve(
    {
      params,
      ...(named && { named }),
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
  schema: Cell["schema"]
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
    let style = saved?.style ?? {}
    let named: Selection["named"] = repair?.before.named ?? (saved && "named" in saved ? saved.named : undefined)
    const overrides = edits?.params ?? {}
    let drawing: unknown = definition
    let params: Readonly<Record<string, Param["default"]>> = {}
    try {
      if (cell) {
        const previous = saved && {
          params: saved.params,
          profile: saved.profile,
          style: saved.style,
          ...(named && { named }),
        }
        const selection = repair
          ? cell.resolve(repair.patch, repair.before)
          : (selected?.selection ?? select(cell, edits, previous))
        ;({ params, profile, style } = selection)
        named = selection.named
        drawing = cell.render(selection)
      } else {
        if (repair) {
          const { before, patch } = repair
          profile = patch.profile === undefined ? before.profile : patch.profile
          const merged = { ...before.style }
          for (const [selector, block] of Object.entries(patch.style ?? {}))
            merged[selector] = { ...merged[selector], ...block }
          style = merged
        }
        if (isParametric(definition)) {
          if (saved && Object.keys(saved.params).length !== Object.keys(definition.params).length)
            throw new TypeError("Expected all saved Params.")
          params = parameters(
            definition.params,
            repair
              ? { ...repair.before.params, ...repair.patch.params }
              : { ...saved?.params, ...changes(definition.params, overrides, edits?.jsonEdits) },
          )
          named = namedEdits(definition.style, edits, named)
          drawing = definition(params, { ...(profile !== null && { profile }), ...(named && { style: named }) })
        } else if (
          named ||
          edits?.style ||
          profile !== null ||
          Object.keys(overrides).length ||
          Object.keys(saved?.params ?? {}).length ||
          Object.keys(repair?.patch.params ?? {}).length
        )
          throw new TypeError("This Drawing has no Params or Profiles.")
        if (isSVGDocument(drawing)) drawing = withOverrides(drawing, style)
      }
    } catch (error) {
      throw new Failure("invalid-input", detail(error))
    }
    if (!isSVGDocument(drawing)) throw new Failure("invalid-input", "Expected an SVG Drawing.")
    try {
      const tree = renderSVG(drawing, { precision })
      const sources = new Map(Array.from(files, ([file, digest]) => [local(dirname(entry), file), digest]))
      const selection = { params, profile, style, ...(named && { named }) }
      const provenance = {
        ...(cell
          ? { matrix: local(base, entry), variantId: cell.variantId, renderOrderIndex: cell.renderOrderIndex }
          : { drawing: local(base, entry) }),
        ...(await evidence(tree, selection, { sources, ...(cell && { variantId: cell.variantId }) })),
        sumiVersion,
      }
      const repaired =
        repair &&
        decodeVariant({
          ...(named || Object.values(params).some((v) => Array.isArray(v) || (typeof v === "string" && !v.trim()))
            ? { schemaVersion: "sumi.variant/2", named: named ?? {} }
            : { schemaVersion: "sumi.variant/1" }),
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
        schema: cell?.schema ?? (isParametric(definition) ? definition.params : {}),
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
