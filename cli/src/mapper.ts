import { project } from "./loader/script.js"
import { specifier } from "./loader/resolve.js"

function respond(method: string, params: { content?: string; fileName: string }) {
  switch (method) {
    case "initialize":
      return { positionEncoding: "utf-16", diagnosticSource: "svgx" }
    case "openProject":
      return {}
    case "closeProject":
      return null
    case "transform": {
      const text = params.content
      if (typeof text !== "string") throw new Error("Missing SVGX source.")
      try {
        return { extension: ".tsx", ...project(text, false, (name) => specifier(params.fileName, name)) }
      } catch (error) {
        // Let TypeScript diagnose incomplete input while the author types.
        if (!(error instanceof SyntaxError)) throw error
        return { extension: ".tsx", text, mappings: [[0, text.length, 0, text.length, 0]] }
      }
    }
    default:
      throw new Error("Unknown mapper method.")
  }
}

// TypeScript frames JSON-RPC messages by byte length, even for UTF-16 mappings.
let pending = Buffer.alloc(0)
for await (const chunk of process.stdin) {
  pending = Buffer.concat([pending, chunk])
  while (pending.length) {
    const split = pending.indexOf("\r\n\r\n")
    if (split < 0) break
    const length = Number(/Content-Length: (\d+)/i.exec(pending.toString("ascii", 0, split))?.[1])
    if (!Number.isSafeInteger(length)) throw new Error("Invalid Content-Length.")
    const end = split + 4 + length
    if (pending.length < end) break
    const body = pending.toString("utf8", split + 4, end)
    pending = pending.subarray(end)
    let id: unknown = null
    let message: string
    try {
      const request = JSON.parse(body)
      if (request.id === undefined) continue
      id = request.id
      message = JSON.stringify({ jsonrpc: "2.0", id, result: respond(request.method, request.params) })
    } catch (error) {
      const code = error instanceof SyntaxError ? -32700 : -32602
      message = JSON.stringify({
        jsonrpc: "2.0",
        id,
        error: { code, message: error instanceof Error ? error.message : "Invalid mapper request." },
      })
    }
    process.stdout.write("Content-Length: " + Buffer.byteLength(message) + "\r\n\r\n" + message)
  }
}
