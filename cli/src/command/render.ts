import { realpathSync } from "node:fs"
import { dirname, relative, resolve, sep } from "node:path"
import {
  canvasOf,
  convertUnit,
  inspectScene,
  isDrawing,
  isMatrix,
  isParametric,
  parameters,
  styleEdits,
  renderSVG,
  revise,
  decimal,
  withOverrides,
  hash,
  evidence,
  type PreRender,
  type Cell,
  type Param,
  type Provenance,
  type Variant,
  decodeVariant,
} from "@roktas/sumi"
import type { Patch } from "@roktas/sumi/audit"
import { Failure, detail } from "../error.js"
import { load, type Sources } from "../loader/resolve.js"
import { install } from "../output.js"
import { compareReplay, readJSON, variant } from "../variant.js"
import type { Options } from "../parse.js"

function local(base: string, path: string): string {
  return relative(base, path).split(sep).join("/")
}

function parseValue(field: Param | Cell["appearance"][string] | undefined, text: string): Param["default"] {
  switch (field?.kind) {
    case "color":
    case "text":
    case "font":
    case "enum":
      return text
    case "ratio":
      if (text.includes(":")) return text.split(":").map((part) => (part.trim() ? Number(part) : NaN))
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
    default:
      return /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) ? Number(text) : text
  }
}

type Selection = ReturnType<Cell["resolve"]>
export type Selected = { cell: Cell; files: Sources; signal: AbortSignal; selection: Selection }

function changes(schema: Cell["schema"], overrides: Options["params"]) {
  return Object.fromEntries(
    Object.entries(overrides).map(([key, text]) => [key, parseValue(schema[key], text)] as const),
  )
}

function namedEdits(fields: Cell["appearance"], options?: Options, previous?: Selection["named"]) {
  const updates = Object.entries(options?.style ?? {}).map(([key, value]) => [key, parseValue(fields[key], value)])
  if (!previous && !updates.length) return undefined
  return styleEdits(fields, { ...previous, ...Object.fromEntries(updates) })
}

export function select(cell: Cell, edits?: Options, saved?: Selection): Selection {
  const params = changes(cell.schema, edits?.params ?? {})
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
              : { ...saved?.params, ...changes(definition.params, overrides) },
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
        if (isDrawing(drawing)) drawing = withOverrides(drawing, style)
      }
    } catch (error) {
      throw new Failure("invalid-input", detail(error))
    }
    if (!isDrawing(drawing)) throw new Failure("invalid-input", "Expected an SVG Drawing.")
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

async function registration(clean: Prepared, override: string | undefined) {
  const { provenance } = clean
  const review = override === undefined ? clean : await clean.revise({ profile: override })
  if (review.provenance.geometryHash !== provenance.geometryHash)
    throw new Failure("validation-error", "The review Profile changes the Drawing geometry.")
  const { profile } = review.selection
  const printedStyleHash = review.provenance.styleHash
  const { sumiVersion, geometryHash, styleHash } = provenance
  const source =
    "matrix" in provenance
      ? { matrix: provenance.matrix, variantId: provenance.variantId }
      : { drawing: provenance.drawing }
  const digest = await hash([source, sumiVersion, geometryHash, styleHash, profile, printedStyleHash])
  const tag = "M1 " + digest.slice(0, 16)
  const { exportProof } = await import("@roktas/sumi/export")
  try {
    const scene = inspectScene(review.tree)
    const visible = scene.select(scene.ink().map((mark) => mark.stableKey))
    const unknown = visible.find((node) => node.bboxKind.ink === "unknown")
    const ink = visible.flatMap((node) =>
      node.bboxKind.ink === "unknown"
        ? [null]
        : node.inkBboxMm
          ? [{ ...node.inkBboxMm, stableKey: node.stableKey }]
          : [],
    )
    const result = exportProof(review.tree, scene.canvas, ink, tag)
    if (!result) return { unknown: unknown?.stableKey }
    const { document, svg, ...placement } = result
    return { document, svg, proof: { profile, printedStyleHash, tag, ...placement } }
  } catch (error) {
    throw new Failure("validation-error", detail(error))
  }
}

async function crop(
  { original, prolog, precision, root }: PreRender,
  { x, y, width, height, zoom }: NonNullable<Options["crop"]>,
) {
  const canvas = canvasOf(original)
  const { trim, bleed } = canvas
  const imported = root.meta.origin === "derendered"
  const drawingLength = (mm: number) => (imported ? convertUnit(mm, "mm", "px") : canvas.toUnit(mm, "mm"))
  const viewBox = [trim.x + drawingLength(x), trim.y + drawingLength(y), drawingLength(width), drawingLength(height)]
  const paper = (mm: number) => decimal(mm * zoom, precision) + "mm"
  if ([width, height].some((mm) => paper(mm) === "0mm" || decimal(drawingLength(mm), precision) === "0"))
    throw new RangeError("Increase precision to represent the crop.")
  // Keep the original viewport for percentage lengths and nested SVG content.
  const metadata = [],
    children = []
  for (const child of original.children) {
    if (child.kind === "element" && child.tag === "metadata") metadata.push(child)
    else children.push(child)
  }
  const viewport = imported
    ? { x: "0", y: "0", width: original.attrs.width ?? "300", height: original.attrs.height ?? "150" }
    : bleed
  const sheet = revise(original, {
    attrs: { ...original.attrs, ...viewport },
    children,
  })
  const namespaces = Object.fromEntries(
    Object.entries(original.attrs).filter(([key]) => key === "xmlns" || key.startsWith("xmlns:")),
  )
  const frame = revise(original, {
    attrs: {
      ...namespaces,
      width: paper(width),
      height: paper(height),
      viewBox: viewBox.map((n) => decimal(n, precision)).join(" "),
    },
    children: [...metadata, sheet],
  })
  const document = imported ? (await import("@roktas/sumi/derender")).sanitize([...prolog, frame]) : [...prolog, frame]
  return { document, svg: renderSVG(document, { precision }).svg }
}

export async function render(
  options: Options,
  sumiVersion: string,
  selected?: Selected,
): Promise<{ svg: string; payload: object; failure?: Failure }> {
  const clean = await prepare(options.proof ? { ...options, profile: undefined } : options, sumiVersion, selected)
  const { provenance, files } = clean
  const result = options.proof ? await registration(clean, options.profile) : undefined
  if (result && "unknown" in result)
    return {
      svg: "",
      payload: { complete: false, provenance },
      failure: new Failure(
        "incomplete-proof",
        "Cannot measure the clearance for Proof marks at " + result.unknown + ".",
        3,
      ),
    }
  let frame
  try {
    if (options.crop) frame = await crop(clean.tree, options.crop)
  } catch (error) {
    throw new Failure("validation-error", detail(error))
  }
  const svg = frame?.svg ?? result?.svg ?? clean.tree.svg
  const { output, overwrite } = options
  selected?.signal.throwIfAborted()
  let content: string | Uint8Array = svg
  if (options.format === "png") {
    const { exportPNG, BackendUnavailable } = await import("@roktas/sumi/export")
    const { prolog, original, precision } = clean.tree
    try {
      content = await exportPNG(frame?.document ?? result?.document ?? [...prolog, original], { precision })
    } catch (error) {
      if (error instanceof BackendUnavailable) throw new Failure("backend-unavailable", detail(error), 6)
      if (error instanceof RangeError || error instanceof TypeError)
        throw new Failure("validation-error", detail(error))
      throw new Failure("output-error", detail(error), 6)
    }
    selected?.signal.throwIfAborted()
  }
  if (output) install(output, content, overwrite, files)
  return {
    svg,
    payload: {
      complete: true,
      provenance,
      ...(result && { proof: result.proof }),
      ...(options.crop && { crop: options.crop }),
      ...(output ? { output, bytes: Buffer.byteLength(content) } : { svg }),
    },
  }
}
