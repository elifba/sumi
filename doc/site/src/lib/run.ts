import type { Pair } from "./theme"
import worker from "./worker.ts?worker&url"
import DOMPurify from "dompurify"

// The frame has an opaque origin. Its disposable worker inherits the network restrictions.
const frame = `<!doctype html>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; worker-src blob:">
<script>
addEventListener("message", ({data, ports:[port]}) => {
  const worker = new Worker(URL.createObjectURL(new Blob([data.code],{type:"text/javascript"})))
  worker.onmessage = event => port.postMessage(event.data)
  worker.onerror = () => port.postMessage({error:"Could not start the SVGX worker."})
  setTimeout(() => worker.terminate(), 5000)
  worker.postMessage(data.input)
}, {once:true})
</script>`

export async function run(input: unknown) {
  const response = await fetch(worker)
  if (!response.ok) throw new Error("Could not load the SVGX compiler.")
  const code = await response.text()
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
  const xml = new DOMParser().parseFromString(svg, "image/svg+xml")
  const root = xml.documentElement
  if (
    !(root instanceof SVGSVGElement) ||
    xml.doctype ||
    xml.querySelector("parsererror") ||
    xml.childNodes.length !== 1
  )
    throw new Error("Expected one SVG document.")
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
