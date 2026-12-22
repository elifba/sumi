import { extname } from "node:path"
import { parse } from "@babel/parser"
import { parseDoc, type Doc } from "@roktas/sumi/scene"
import { Failure, detail } from "../error.js"
import { source, type Sources } from "../loader/resolve.js"
import { separate } from "../loader/script.js"

type FileDoc = Doc & { fileName: string; lineNumber: number }

// Only literal exports are readable before the host authorizes module execution.
export function preamble(path: string, files: Sources): FileDoc | null {
  const ext = extname(path).toLowerCase()
  if (ext && ![".svgx", ".tsx", ".ts", ".js", ".mjs"].includes(ext))
    throw new Failure("invalid-input", "Expected a Drawing module.")
  const code = source(path, files)
  if (!ext && !/^#![^\r\n]*\bsvgx\b/.test(code)) throw new Failure("invalid-input", "Expected an svgx shebang.")
  if (!code.includes("doc")) return null
  try {
    const program =
      ext === ".svgx" || !ext
        ? separate(code).program
        : parse(code, { sourceType: "module", plugins: ext === ".ts" ? ["typescript"] : ["typescript", "jsx"] }).program
    for (const statement of program.body) {
      if (statement.type !== "ExportNamedDeclaration" || statement.declaration?.type !== "VariableDeclaration") continue
      for (const { id, init } of statement.declaration.declarations) {
        if (id.type !== "Identifier" || id.name !== "doc") continue
        const text =
          init?.type === "StringLiteral"
            ? init.value
            : init?.type === "TemplateLiteral" && !init.expressions.length
              ? init.quasis[0]?.value.cooked
              : undefined
        if (statement.declaration.kind !== "const" || typeof text !== "string")
          throw new TypeError("Use a string literal for export const doc.")
        return { fileName: path, lineNumber: id.loc?.start.line ?? 1, ...parseDoc(text) }
      }
    }
    return null
  } catch (error) {
    throw new Failure("invalid-input", detail(error))
  }
}

export function preambles(files: Sources): FileDoc[] {
  const entries = []
  const current: Sources = new Map()
  for (const [file, digest] of files) {
    if (/\.(json|svg)$/i.test(file)) continue
    const entry = preamble(file, current)
    if (current.get(file) !== digest) throw new Failure("invalid-input", "Source changed during inspection.")
    if (entry) entries.push(entry)
  }
  return entries
}
