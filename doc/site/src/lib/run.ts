import type { Pair } from "./theme"
import worker from "./worker.ts?worker&url"
import DOMPurify from "dompurify"

// The frame has an opaque origin. Its disposable worker inherits the network restrictions.
const frame = `<!doctype html>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; worker-src blob:">
<script>
addEventListener("message", ({data, ports:[port]}) => {
  const url = URL.createObjectURL(new Blob([data.code],{type:"text/javascript"}))
  const worker = new Worker(url)
  let done = false
  const finish = result => {
    if (done) return
    done = true
    clearTimeout(timer)
    worker.terminate()
    URL.revokeObjectURL(url)
    port.postMessage(result)
    port.close()
  }
  const timer = setTimeout(() => finish({error:"Run stopped after five seconds. Check loops and repeat counts."}), 5000)
  worker.onmessage = event => finish(event.data)
  worker.onerror = () => finish({error:"Could not start the SVGX worker."})
  worker.postMessage(data.input)
}, {once:true})
</script>`

let compiler: Promise<string> | undefined
async function load() {
  const response = await fetch(worker)
  if (!response.ok) throw new Error("Could not load the SVGX compiler.")
  return response.text()
}

export async function run(input: unknown) {
  const code = await (compiler ??= load().catch((error) => {
    compiler = undefined
    throw error
  }))
  const sandbox = document.createElement("iframe")
  sandbox.hidden = true
  sandbox.sandbox.add("allow-scripts")
  const { port1, port2 } = new MessageChannel()
  let timer: number | undefined
  try {
    const pair = await new Promise<Pair>((resolve, reject) => {
      timer = window.setTimeout(
        () => reject(new Error("Run stopped after five seconds. Check loops and repeat counts.")),
        5000,
      )
      port1.addEventListener(
        "message",
        ({ data }) => {
          if (typeof data?.light === "string" && typeof data.dark === "string") resolve(data)
          else reject(new Error(typeof data?.error === "string" ? data.error : "Invalid SVGX result."))
        },
        { once: true },
      )
      port1.start()
      sandbox.addEventListener("load", () => sandbox.contentWindow?.postMessage({ code, input }, "*", [port2]), {
        once: true,
      })
      sandbox.srcdoc = frame
      document.body.append(sandbox)
    })
    const light = await image(pair.light)
    const dark = pair.dark === pair.light ? light : await image(pair.dark)
    return { light, dark }
  } finally {
    clearTimeout(timer)
    port1.close()
    sandbox.remove()
  }
}

async function image(svg: string) {
  // A program can post its own message. Inspect the result before offering a standalone download.
  if (svg.length > 4_194_304) throw new RangeError("SVG input limit exceeded.")
  const xml = new DOMParser().parseFromString(svg, "image/svg+xml")
  const root = xml.documentElement
  const top = Array.from(xml.childNodes)
  if (
    !(root instanceof SVGSVGElement) ||
    xml.doctype ||
    xml.querySelector("parsererror, animate, animateMotion, animateTransform, set, discard") ||
    top.filter((node) => node.nodeType === Node.ELEMENT_NODE).length !== 1 ||
    top.some((node) => node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.COMMENT_NODE)
  )
    throw new Error("Expected one SVG document.")
  const ids = new Map<string, Element>()
  let count = 0
  function inspect(node: Element, depth: number) {
    if (++count > 50_000 || depth > 96) throw new RangeError("SVG tree limit exceeded.")
    if (node.id && !ids.has(node.id)) ids.set(node.id, node)
    for (const child of node.children) inspect(child, depth + 1)
  }
  inspect(root, 1)
  const active = new Set<Element>()
  const memo = new Map<Element, { count: number; depth: number }>()
  function expand(node: Element, level: number): { count: number; depth: number } {
    const named = node.id !== ""
    if (named) {
      if (active.has(node)) throw new TypeError("Cyclic SVG reference.")
      const cached = memo.get(node)
      if (cached) return cached
      active.add(node)
    }
    if (level >= 128) throw new RangeError("SVG reference depth limit exceeded.")
    let nodes = 1
    let depth = 1
    function follow(next: Element) {
      const sub = expand(next, level + 1)
      nodes += sub.count
      depth = Math.max(depth, sub.depth + 1)
      if (nodes > 200_000 || depth > 128) throw new RangeError("SVG expansion limit exceeded.")
    }
    for (const child of node.children) follow(child)
    if (node.localName === "use") {
      const href = node.getAttribute("href") ?? node.getAttributeNS("http://www.w3.org/1999/xlink", "href")
      if (href?.startsWith("#")) {
        const target = ids.get(href.slice(1))
        if (target) follow(target)
      }
    }
    const result = { count: nodes, depth }
    if (named) {
      active.delete(node)
      memo.set(node, result)
    }
    return result
  }
  expand(root, 0)
  // Images never enter the page DOM. Preserve SVG IDs that coincide with HTML properties.
  DOMPurify.sanitize(root.cloneNode(true), {
    IN_PLACE: true,
    SANITIZE_DOM: false,
    ADD_TAGS: ["use"],
    USE_PROFILES: { svg: true, svgFilters: true },
  })
  const external = /@|\\|\/\*|url\s*\(\s*(?!#)|image-set\s*\(/i
  if (
    DOMPurify.removed.length ||
    [...xml.querySelectorAll("style")].some((el) => external.test(el.textContent)) ||
    [...xml.querySelectorAll("*")].some((el) =>
      [...el.attributes].some((a) =>
        a.localName === "href" ? !a.value.startsWith("#") : a.localName === "base" || external.test(a.value),
      ),
    )
  )
    throw new Error("Use static SVG with local references only.")
  const img = new Image()
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)
  await img.decode()
  return img.src
}
