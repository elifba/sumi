import type { Pair } from "./preview"
import { parse } from "@elifba/sumi/derender"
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
  // Validate untrusted worker output via Derender's static SVG2 parser (tree, cycle and <use> expansion limits).
  parse(svg)
  const xml = new DOMParser().parseFromString(svg, "image/svg+xml")
  const root = xml.documentElement
  if (!(root instanceof SVGSVGElement) || xml.querySelector("parsererror")) {
    throw new Error("Expected one SVG document.")
  }
  // Defense-in-depth screening before offering a standalone download.
  DOMPurify.sanitize(root.cloneNode(true), {
    IN_PLACE: true,
    SANITIZE_DOM: false,
    ADD_TAGS: ["use"],
    USE_PROFILES: { svg: true, svgFilters: true },
  })
  if (DOMPurify.removed.length) throw new Error("Use static SVG with local references only.")
  const img = new Image()
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)
  await img.decode()
  return img.src
}
