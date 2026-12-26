const vscode = require("vscode")
const { execFile } = require("node:child_process")
const { existsSync } = require("node:fs")
const { join } = require("node:path")

function invoke(document, action) {
  const cwd = vscode.workspace.getWorkspaceFolder(document.uri)?.uri.fsPath
  if (!cwd) throw new Error("Open the folder that contains the SVGX project.")
  const tools = [".local/var/js/node_modules/@elifba/sumi", "node_modules/@elifba/sumi", ".local/var/js/build"]
    .map((root) => join(cwd, root, "cli/svgx/tools.js"))
    .concat(join(__dirname, "..", "..", "..", "cli", "svgx", "tools.js"))
    .find((file) => existsSync(file))
  if (!tools) throw new Error("Build Sumi or install @elifba/sumi in this workspace.")
  return new Promise((resolve, reject) => {
    const child = execFile(
      "node",
      [tools, action, "--stdin", document.fileName],
      { cwd, timeout: 5000, maxBuffer: 32 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error && !(action === "lint" && error.code === 1)) reject(new Error(stderr || error.message))
        else resolve(stdout)
      },
    )
    child.stdin.on("error", reject)
    child.stdin.end(document.getText())
  })
}

exports.activate = function (context) {
  const diagnostics = vscode.languages.createDiagnosticCollection("oxlint")
  const selector = { scheme: "file", pattern: "**/*.svgx" }
  async function lint(document) {
    if (!vscode.languages.match(selector, document)) return
    const version = document.version
    try {
      const output = await invoke(document, "lint")
      if (document.isClosed || version !== document.version) return
      const items = []
      for (const line of output.split(/\r?\n/)) {
        if (!line.startsWith(document.fileName + ":")) continue
        const match = /^:(\d+):(\d+): (.*) \[(\w+)\//.exec(line.slice(document.fileName.length))
        if (!match) continue
        const pos = new vscode.Position(Number(match[1]) - 1, Number(match[2]) - 1)
        const range = document.getWordRangeAtPosition(pos) ?? new vscode.Range(pos, pos)
        const severity = match[4] === "Error" ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning
        const diagnostic = new vscode.Diagnostic(range, match[3], severity)
        diagnostic.source = "oxlint"
        items.push(diagnostic)
      }
      diagnostics.set(document.uri, items)
    } catch (error) {
      if (document.isClosed || version !== document.version) return
      diagnostics.delete(document.uri)
      console.error(error)
    }
  }
  context.subscriptions.push(
    diagnostics,
    vscode.languages.registerDocumentFormattingEditProvider(selector, {
      async provideDocumentFormattingEdits(document) {
        const version = document.version
        const input = document.getText()
        const output = await invoke(document, "format")
        return document.isClosed || version !== document.version || output === input
          ? []
          : [
              vscode.TextEdit.replace(
                new vscode.Range(document.positionAt(0), document.positionAt(input.length)),
                output,
              ),
            ]
      },
    }),
    vscode.workspace.onDidOpenTextDocument(lint),
    vscode.workspace.onDidSaveTextDocument(lint),
    vscode.workspace.onDidCloseTextDocument((document) => diagnostics.delete(document.uri)),
  )
  vscode.workspace.textDocuments.forEach(lint)
}
