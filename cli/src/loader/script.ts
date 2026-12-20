import { parse } from "@babel/parser"

function program(code: string) {
  return parse(code, { sourceType: "module", plugins: ["typescript", "jsx"] }).program
}

// A line such as <SVG ...> can continue a preceding initializer as a comparison.
// Accept the boundary only if the result parses as a final top-level JSX expression.
export function separate(code: string) {
  try {
    return { input: code, program: program(code) }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    const lines = [...code.matchAll(/\n[ \t]*(?=<(?:[A-Za-z]|>))/g)]
    for (const match of lines.toSorted((a, b) => a[0].length - b[0].length)) {
      const split = match.index + match[0].length
      try {
        const previous = program(code.slice(0, split)).body.at(-1)?.end
        if (!previous) continue
        const input = code.slice(0, previous) + ";" + code.slice(previous)
        const parsed = program(input)
        const last = parsed.body.at(-1)
        if (
          last?.type === "ExpressionStatement" &&
          last.start === split + 1 &&
          (last.expression.type === "JSXElement" || last.expression.type === "JSXFragment")
        )
          return { input, program: parsed }
      } catch (candidate) {
        if (!(candidate instanceof SyntaxError)) throw candidate
      }
    }
    throw error
  }
}

function strip(code: string) {
  return code.replace(/^#![^\r\n]*/, (line) => " ".repeat(line.length))
}

export function project(code: string, runtime = false) {
  if (runtime) code = strip(code)
  const {
    input,
    program: { body, directives },
  } = separate(code)
  const last = body.at(-1)
  if (
    last?.type !== "ExpressionStatement" ||
    last.start == null ||
    last.end == null ||
    body.some(
      (node) =>
        node.type === "ExportDefaultDeclaration" ||
        (node.type === "ExportNamedDeclaration" &&
          node.specifiers.some(({ exported }) => ("name" in exported ? exported.name : exported.value) === "default")),
    )
  ) {
    if (input !== code) throw new SyntaxError("Use one default Drawing per SVGX file.")
    return { text: code, mappings: code ? [[0, code.length, 0, code.length, 0]] : [] }
  }
  // Start before the newline to preserve JSX line and column positions.
  const start = body.at(-2)?.end ?? directives.at(-1)?.end ?? 0
  const end = input[last.end - 1] === ";" ? last.end - 1 : last.end
  const offset = input.length - code.length
  const head = code.slice(0, start - offset)
  // For a same-line expression, let OXC capture the original columns before adding the export.
  if (runtime && !code.slice(head.length, last.start - offset).includes("\n")) {
    return { text: code, mappings: [], finish: script }
  }
  const insert = (head.length ? ";" : "") + "export default ("
  const expression = code.slice(head.length, end - offset)
  const tail = code.slice(end - offset)
  const text = head + insert + expression + ")" + tail
  const mappings = [
    [0, head.length, 0, head.length, 0],
    [head.length + insert.length, expression.length, head.length, expression.length, 0],
    [text.length - tail.length, tail.length, code.length - tail.length, tail.length, 0],
  ].filter((segment) => segment[1])
  return { text, mappings }
}

export function script(code: string): string {
  return project(strip(code)).text
}
