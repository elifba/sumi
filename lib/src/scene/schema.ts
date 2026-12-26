import {
  decode,
  dictionary,
  digest,
  finite,
  flag,
  index,
  list,
  name,
  nullable,
  object,
  oneOf,
  text,
  type Decoded,
  type Guard,
} from "../core/codec.js"
import { styleProperties } from "#vocabulary"
import type { Affine } from "../geometry/index.js"

const point = object({ x: finite, y: finite })
const positive: Guard<number> = (value, path): value is number => finite(value, path) && value > 0
export const size: Guard<number> = (value, path): value is number => finite(value, path) && value >= 0
export const rect = object({ x: finite, y: finite, width: size, height: size })
export const bounds = rect
export const box = nullable(rect)
export const source = object({ file: name, line: index, column: index })
const kind = oneOf("analytic", "dom", "unknown")
const six = list(finite, 6)
const affine: Guard<Affine> = (value, path): value is Affine => six(value, path)
const originName = oneOf("paper", "inner", "center")
const pair = list(finite, 2)
const origin: Guard<Decoded<typeof originName> | readonly [number, number]> = (
  value,
  path,
): value is Decoded<typeof originName> | readonly [number, number] => originName(value, path) || pair(value, path)
const canvasRect = object({ x: finite, y: finite, width: positive, height: positive })
const canvas = object(
  {
    unit: oneOf("px", "mm", "cm", "in", "pt"),
    origin,
    margin: list(size, 4),
    trim: canvasRect,
    inner: canvasRect,
    bleed: canvasRect,
    localToMm: affine,
    mmToLocal: affine,
    mmToPDF: affine,
    pdfToMm: affine,
  },
  { scale: positive, viewBox: list(finite, 4), medium: oneOf("paper", "transparent", "wood", "acrylic", "dark") },
)

const segment = object(
  {
    command: oneOf("L", "H", "V", "Z", "C", "S", "Q", "T", "A"),
    from: point,
    to: point,
    start: flag,
  },
  {
    bezier: object({ first: point, last: point }),
    arc: object({ center: point, u: point, v: point, large: flag, sweep: flag }),
  },
)
const style = object({}, Object.fromEntries(Array.from([...styleProperties, "filter"], (key) => [key, text])))
const fill = oneOf(true, false, "mixed")
const node = object(
  {
    stableKey: name,
    parent: nullable(name),
    tag: name,
    origin: oneOf("authored", "derendered"),
    geometryBounds: box,
    strokeBounds: box,
    inkBounds: box,
    boundsKind: object({ geometry: kind, stroke: kind, ink: kind }),
    localToMm: affine,
    points: list(point),
    style,
  },
  {
    id: name,
    class: text,
    href: name,
    fillable: fill,
    strokeWidthLocked: flag,
    strokeWidthParam: name,
    source,
    segments: list(segment),
    text,
    strokeWidth: size,
    conservative: oneOf(true),
  },
)
const png: Guard<string> = (value, path): value is string =>
  text(value, path) &&
  value.length % 4 === 0 &&
  value.length >= 60 &&
  /^iVBORw0KGgoAAAANSUhEUg[A-Za-z0-9+/]+={0,2}$/.test(value)
const snapshot = object(
  { schemaVersion: oneOf("sumi.scene/1"), unit: oneOf("mm"), canvas, nodes: list(node) },
  {
    sourceSha256: digest,
    inputsSha256: digest,
    previewPNG: png,
    paintServers: dictionary(name),
    resources: dictionary(name),
  },
)
export type SceneSnapshot = Decoded<typeof snapshot>
export type SnapshotNode = Decoded<typeof node>
export type Fingerprints = Pick<SceneSnapshot, "sourceSha256" | "inputsSha256">

export function decodeScene(value: unknown): SceneSnapshot {
  const result = decode(snapshot, value)
  if (result.paintServers) {
    for (const key of Object.keys(result.paintServers)) {
      if (!/^url\(#.+\)$/.test(key)) throw new TypeError("Invalid paint server key " + key + ".")
    }
  }
  if (result.resources) {
    for (const key of Object.keys(result.resources)) {
      if (!/^url\(#.+\)$/.test(key)) throw new TypeError("Invalid resource key " + key + ".")
    }
  }
  if (!result.nodes.length) throw new TypeError("Expected an SVG root.")
  const parents = new Set<string>()
  for (const [i, item] of result.nodes.entries()) {
    if (!i ? item.tag !== "svg" || item.parent !== null : !item.parent || !parents.has(item.parent))
      throw new TypeError("Invalid parent for " + item.stableKey + ".")
    if (parents.has(item.stableKey)) throw new TypeError("Duplicate occurrence " + item.stableKey + ".")
    parents.add(item.stableKey)
    for (const key of ["geometry", "stroke", "ink"] as const) {
      if (item.boundsKind[key] === "unknown" && item[`${key}Bounds`] !== null)
        throw new TypeError("Unexpected unknown bound for " + item.stableKey + ".")
    }
    if ((item.tag === "path") !== (item.segments !== undefined))
      throw new TypeError("Invalid path evidence for " + item.stableKey + ".")
    let previous: Decoded<typeof point> | undefined
    let start: Decoded<typeof point> | undefined
    for (const edge of item.segments ?? []) {
      if (edge.start) start = edge.from
      else if (!previous || edge.from.x !== previous.x || edge.from.y !== previous.y)
        throw new TypeError("Disconnected segment for " + item.stableKey + ".")
      if (edge.command === "Z" && (!start || edge.to.x !== start.x || edge.to.y !== start.y))
        throw new TypeError("Invalid closing segment for " + item.stableKey + ".")
      previous = edge.command === "Z" ? undefined : edge.to
      if ("CSQT".includes(edge.command) !== !!edge.bezier || (edge.arc && edge.command !== "A"))
        throw new TypeError("Invalid curve for " + item.stableKey + ".")
    }
  }
  return result
}
