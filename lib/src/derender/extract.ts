import {
  CDATA,
  revise,
  element,
  preRender,
  scopedCSS,
  withStyles,
  type Document,
  type ElementNode,
  type Occurrence,
  type PaintRules,
  type StyleRules,
  type VNode,
} from "../core/index.js"
import { presentation } from "#vocabulary"
import { imported, origins } from "../core/vnode.js"
import { maxSize, sanitize } from "./sanitize.js"

export function references(node: ElementNode): string[] {
  const refs = (imported.get(node)?.references ?? []).map((ref) => ref.slice(1))
  for (const key of ["aria-labelledby", "aria-describedby"]) {
    const value = node.attrs[key]
    if (typeof value === "string") refs.push(...value.split(/\s+/).filter(Boolean))
  }
  return refs
}

function copy(node: Occurrence, inherited: Record<string, unknown>, prefix = ""): ElementNode {
  const attrs: Record<string, unknown> = { ...inherited, ...node.original.attrs }
  if (inherited["_:doc"] && node.original.attrs["_:doc"])
    attrs["_:doc"] = [inherited["_:doc"], node.original.attrs["_:doc"]].join("\n")
  // Materialize the matched rules because ancestor selectors no longer have their context.
  if (Object.keys(node.css).length)
    attrs.style = Object.entries(node.css)
      .map(([name, value]) => name + ":" + value)
      .join(";")
  if (prefix) {
    for (const [key, value] of Object.entries(attrs)) {
      if (typeof value !== "string") continue
      if (key === "id") attrs[key] = prefix + value
      else if (key === "href" || key === "xlink:href") attrs[key] = "#" + prefix + value.slice(1)
      else if (key === "aria-labelledby" || key === "aria-describedby")
        attrs[key] = value.replace(/\S+/g, (id) => prefix + id)
      else if (["fill", "stroke", "mask", "clip-path", "style"].includes(key))
        attrs[key] = value.replaceAll("url(#", "url(#" + prefix)
    }
  }
  const children: VNode[] = []
  for (const child of node.children) {
    if (child.kind !== "element") children.push(child)
    else if (child.tag !== "style") children.push(copy(child, {}, prefix))
  }
  const result = element(node.tag, { ...attrs, children })
  const origin = origins.get(node.original)
  if (origin) origins.set(result, origin)
  return result
}

type Selection = { target: string; styles?: "local" | "computed"; keep?: readonly string[] }

export function extract(document: Document, selection: string | Selection): Document {
  const { target, styles = "computed" } = typeof selection === "string" ? { target: selection } : selection
  if (styles !== "computed" && styles !== "local") throw new TypeError("Invalid SVG style selection.")
  let verified = sanitize(document)
  if (styles === "local") {
    // Validate the entire input before excluding editor styles. Resolve the remaining CSS and references again.
    function local(node: VNode): VNode {
      if (node.kind !== "element" || (node.attrs.id && "#" + node.attrs.id === target)) return node
      return revise(node, {
        children: node.children.filter((child) => child.kind !== "element" || child.tag !== "style").map(local),
      })
    }
    verified = sanitize("kind" in verified ? local(verified) : verified.map(local))
  }
  const { root, ids, prolog } = preRender(verified)
  const selected = target.startsWith("#") && ids.get(target.slice(1))
  if (!selected) throw new TypeError(`Unknown SVG target ${target}.`)
  const keep = typeof selection === "string" ? undefined : selection.keep
  if (selected === root && keep === undefined) return verified
  const parents = new Map<Occurrence, Occurrence>()
  function index(node: Occurrence): void {
    for (const child of node.children)
      if (child.kind === "element") {
        parents.set(child, node)
        index(child)
      }
  }
  index(root)
  if (keep !== undefined) {
    if (!Array.isArray(keep) || !keep.length) throw new TypeError("Expected at least one SVG target.")
    const retain = new Set<Occurrence>(),
      full = new Set<Occurrence>()
    const queue: Occurrence[] = []
    function mark(node: Occurrence) {
      for (
        let current: Occurrence | undefined = node;
        current && !retain.has(current);
        current = parents.get(current)
      ) {
        retain.add(current)
        for (const id of references(current.original)) {
          const dep = ids.get(id)
          if (!dep) throw new TypeError("Unknown SVG dependency #" + id + ".")
          queue.push(dep)
        }
      }
    }
    for (const key of keep) {
      const node = typeof key === "string" && key.startsWith("#") && ids.get(key.slice(1))
      if (!node) throw new TypeError("Unknown SVG target " + key + ".")
      let parent: Occurrence | undefined = node
      while (parent && parent !== selected) parent = parents.get(parent)
      if (!parent) throw new TypeError("Target outside selected group " + key + ".")
      queue.push(node)
    }
    for (const node of queue) {
      if (full.has(node)) continue
      full.add(node)
      mark(node)
      for (const child of node.children) if (child.kind === "element") queue.push(child)
    }
    // Materialize the matched CSS before removing unrelated branches.
    function prune(node: Occurrence): Occurrence {
      if (full.has(node)) return node
      return {
        ...node,
        children: node.children.flatMap((child): typeof node.children =>
          child.kind !== "element" ? [child] : retain.has(child) ? [prune(child)] : [],
        ),
      }
    }
    const reduced = sanitize([...prolog, copy(prune(root), {})])
    return selected === root ? reduced : extract(reduced, { target, styles })
  }
  let docSize = 0
  function inherited(node: Occurrence, detached = false): Record<string, unknown> {
    const attrs: Record<string, unknown> = {}
    const docs: string[] = []
    for (let parent = parents.get(node); parent; parent = parents.get(parent)) {
      const text = parent.attrs["_:doc"]
      if (detached && parent !== root && text) {
        if ((docSize += text.length) > maxSize) throw new RangeError("SVG work limit exceeded.")
        docs.push(text)
      }
      for (const [key, value] of Object.entries({ ...parent.original.attrs, ...parent.css })) {
        if (Object.hasOwn(attrs, key) || ["visibility", "display", "opacity", "overflow"].includes(key)) continue
        if (
          (styles === "computed" && Object.hasOwn(presentation, key)) ||
          (key.startsWith("xmlns:") && parent !== root)
        )
          attrs[key] = value
      }
    }
    if (docs.length) attrs["_:doc"] = docs.toReversed().join("\n")
    return attrs
  }
  // An accessible name can refer back to a container. Keep its description without copying the selection again.
  const enclosing = new Set<Occurrence>()
  for (let parent = parents.get(selected); parent; parent = parents.get(parent)) enclosing.add(parent)
  const needed = new Map<Occurrence, Occurrence>()
  function description(node: Occurrence) {
    return node !== selected && (node.tag === "title" || node.tag === "desc")
  }
  function included(node: Occurrence) {
    const parent = parents.get(node)
    return parent && needed.has(parent) && (!enclosing.has(parent) || description(node))
  }
  const pending = [selected]
  const rootDescriptions: Occurrence[] = []
  let rootReferenced = false
  for (const node of pending) {
    if (node === root) {
      if (rootReferenced) continue
      rootReferenced = true
      for (const child of root.children) {
        if (child.kind === "element" && description(child)) {
          rootDescriptions.push(child)
          pending.push(child)
        }
      }
      for (const key of ["aria-labelledby", "aria-describedby"]) {
        const value = root.original.attrs[key]
        if (typeof value !== "string") continue
        for (const id of value.split(/\s+/).filter(Boolean)) {
          const dep = ids.get(id)
          if (!dep) throw new TypeError(`Unknown SVG dependency #${id}.`)
          pending.push(dep)
        }
      }
      continue
    }
    if (needed.has(node)) continue
    const children = enclosing.has(node)
      ? node.children.filter((child) => child.kind === "element" && description(child))
      : node.children
    needed.set(node, children === node.children ? node : { ...node, children })
    for (const child of children) if (child.kind === "element") pending.push(child)
    const refs = references(node.original)
    if (!included(node)) {
      const paint = inherited(node)
      for (const key of ["fill", "stroke"]) {
        const value = node.css[key] ?? node.original.attrs[key] ?? paint[key]
        if (typeof value === "string" && value.startsWith("url(#")) refs.push(value.slice(5, -1))
      }
    }
    for (const id of refs) {
      const dep = ids.get(id)
      if (!dep) throw new TypeError(`Unknown SVG dependency #${id}.`)
      pending.push(dep)
    }
  }
  const rootSet = new Set(rootDescriptions)
  const dependencies: ElementNode[] = []
  for (const node of ids.values()) {
    const dependency = needed.get(node)
    if (dependency && node !== selected && !included(node) && !rootSet.has(node))
      dependencies.push(copy(dependency, inherited(node, true)))
  }
  const children = [
    ...rootDescriptions.map((node) => copy(node, {})),
    ...(dependencies.length ? [element("defs", { children: dependencies })] : []),
    copy(selected, inherited(selected, true)),
  ]
  const attrs: Record<string, unknown> = { ...root.original.attrs }
  for (const key of Object.keys(presentation)) delete attrs[key]
  delete attrs.style
  delete attrs.display
  delete attrs.visibility
  delete attrs["clip-path"]
  delete attrs.mask
  if (!rootReferenced) {
    for (const key of ["aria-labelledby", "aria-describedby"]) {
      const value = attrs[key]
      if (typeof value !== "string") continue
      const kept = value
        .split(/\s+/)
        .filter((id) => {
          const item = ids.get(id)
          return item && needed.has(item)
        })
        .join(" ")
      if (kept) attrs[key] = kept
      else delete attrs[key]
    }
  }
  return sanitize([...prolog, element("svg", { ...attrs, children })])
}

type ViewportOption = Readonly<{
  x?: number
  y?: number
  width?: number
  height?: number
  viewBox?: string | readonly [number, number, number, number]
}>
type CropRect = Readonly<{ x: number; y: number; width: number; height: number }>
type Fragment =
  | string
  | ((Selection | { target?: never }) & {
      prefix?: string
      resource?: string
      viewport?: ViewportOption
      crop?: CropRect
      stripClasses?: boolean
      rules?: PaintRules
    })

function stripClassesFrom(node: VNode): VNode {
  if (node.kind !== "element") return node
  const { class: _class, ...attrs } = node.attrs
  return revise(node, { attrs, children: node.children.map(stripClassesFrom) })
}

export function scopedStyle(scope: string, rules: StyleRules | PaintRules, options: { id?: string } = {}): ElementNode {
  const css = scopedCSS(scope, rules)
  return element("style", {
    ...(options.id !== undefined && { id: options.id }),
    type: "text/css",
    children: CDATA({ children: css }),
  })
}

export function fragment(document: Document, options?: Fragment): ElementNode {
  if (
    typeof options === "object" &&
    options.target === undefined &&
    options.prefix === undefined &&
    options.resource === undefined &&
    options.viewport === undefined &&
    options.crop === undefined &&
    options.stripClasses === undefined &&
    options.rules === undefined
  )
    throw new TypeError("Expected a target or prefix.")
  let result =
    options === undefined || (typeof options === "object" && options.target === undefined)
      ? document
      : extract(document, options)
  if (typeof options === "object") {
    if (options.stripClasses)
      result = sanitize("kind" in result ? stripClassesFrom(result) : result.map(stripClassesFrom))
    if (options.rules) result = sanitize(withStyles(result, { paint: options.rules }))
    if (options.viewport || options.crop) {
      const rootNode = "kind" in result ? result : result.at(-1)
      if (rootNode?.kind !== "element") throw new TypeError("Expected an SVG document.")
      const patch: Record<string, string> = {}
      if (options.crop) {
        const { x, y, width, height } = options.crop
        if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0)
          throw new RangeError("Invalid crop rectangle.")
        patch.viewBox = `${x} ${y} ${width} ${height}`
      }
      if (options.viewport) {
        const { x, y, width, height, viewBox } = options.viewport
        if (x !== undefined) patch.x = String(x)
        if (y !== undefined) patch.y = String(y)
        if (width !== undefined) patch.width = String(width)
        if (height !== undefined) patch.height = String(height)
        if (viewBox !== undefined) patch.viewBox = Array.isArray(viewBox) ? viewBox.join(" ") : String(viewBox)
      }
      const updated = revise(rootNode, { attrs: { ...rootNode.attrs, ...patch } })
      result = sanitize("kind" in result ? updated : [...result.slice(0, -1), updated])
    }
    if (options.prefix !== undefined) {
      if (
        typeof options.prefix !== "string" ||
        !/^[A-Za-z][A-Za-z0-9-]*$/.test(options.prefix) ||
        options.prefix.length > 128
      )
        throw new TypeError("Invalid SVG ID prefix.")
      result = sanitize(copy(preRender(result).root, {}, options.prefix + "-"))
    }
  }
  const root = "kind" in result ? result : result.at(-1)
  if (root?.kind !== "element") throw new TypeError("Expected an SVG document.")
  return root
}

/** Replace the children of one required element and validate the composed SVG. */
export function replaceChildren(root: ElementNode, target: string, children: readonly VNode[]): ElementNode {
  const original = preRender(root).ids.get(target.slice(1))?.original
  if (!target.startsWith("#") || !original) throw new TypeError("Unknown SVG destination " + target + ".")
  function replace(node: VNode): VNode {
    if (node.kind !== "element") return node
    return revise(node, { children: node === original ? children : node.children.map(replace) })
  }
  return fragment(sanitize(replace(root)))
}
