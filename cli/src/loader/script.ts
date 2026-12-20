import { parse } from "@babel/parser"

export function script(code: string): string {
  const { program } = parse(code, { sourceType: "module", plugins: ["typescript", "jsx"] })
  if (
    program.body.some(
      (node) =>
        node.type === "ExportDefaultDeclaration" ||
        (node.type === "ExportNamedDeclaration" &&
          node.specifiers.some(({ exported }) => ("name" in exported ? exported.name : exported.value) === "default")),
    )
  )
    return code
  const last = program.body.at(-1)
  if (last?.type !== "ExpressionStatement" || last.start == null || last.end == null)
    throw new SyntaxError("End the script with a Drawing expression or export default.")
  // Insert before the intervening newline so JSX keeps its original source coordinates.
  const start = program.body.at(-2)?.end ?? program.directives.at(-1)?.end ?? 0
  const input = code.replace(/^#![^\r\n]*/, (line) => " ".repeat(line.length))
  const end = code[last.end - 1] === ";" ? last.end - 1 : last.end
  return (
    input.slice(0, start) + (start ? ";" : "") + "export default (" + input.slice(start, end) + ")" + input.slice(end)
  )
}
