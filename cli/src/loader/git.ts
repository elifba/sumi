import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative, sep } from "node:path"
import { setImmediate } from "node:timers/promises"
import { Failure, detail } from "../error.js"
import { inside } from "./resolve.js"

export async function revision<T>(
  input: string,
  ref: string,
  read: (entry: string, root: string) => Promise<T>,
): Promise<T> {
  const entry = realpathSync(input)
  const cwd = dirname(entry)
  const env = { ...process.env }
  for (const key of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_PREFIX"]) delete env[key]
  function git(...args: string[]) {
    try {
      return execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).replace(
        /\r?\n$/,
        "",
      )
    } catch (error) {
      if (error instanceof Error && "signal" in error && (error.signal === "SIGINT" || error.signal === "SIGTERM"))
        throw new Failure("cancelled", "Cancelled.", 130)
      if (args[0] === "rev-parse" && error instanceof Error && "status" in error && error.status === 128)
        throw new Failure("missing-baseline", "Cannot read Git reference " + ref + ".")
      throw new Failure("input-read-error", detail(error), 6)
    }
  }
  if (!ref) throw new Failure("missing-baseline", "Expected a Git revision.")
  const repo = realpathSync(git("rev-parse", "--show-toplevel"))
  const commit = git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}")
  const path = relative(repo, entry)
  if (!path || path.startsWith(".." + sep)) throw new Failure("missing-baseline", "Entry outside the repository.")
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "sumi.")))
  const root = join(temp, "tree")
  const controller = new AbortController()
  function cancel() {
    controller.abort(new Failure("cancelled", "Cancelled.", 130))
  }
  process.on("SIGINT", cancel)
  process.on("SIGTERM", cancel)
  try {
    mkdirSync(root)
    env.GIT_INDEX_FILE = join(temp, "index")
    git("-C", repo, "read-tree", commit)
    // Historical sources must not pass through the host's checkout filters.
    const filters = git("config", "--list", "--name-only", "-z")
      .split("\0")
      .filter((key) => /^filter\..+\.(smudge|process|required)$/.test(key))
      .flatMap((key) => ["-c", key + (key.endsWith(".required") ? "=false" : "=")])
    git("-C", repo, ...filters, "checkout-index", "--all", "--prefix=" + root + sep)
    const file = join(root, path)
    if (!existsSync(file)) throw new Failure("missing-baseline", "The revision does not contain " + path + ".")
    inside(file, root)
    await setImmediate()
    controller.signal.throwIfAborted()
    const result = await read(file, root)
    await setImmediate()
    controller.signal.throwIfAborted()
    return result
  } finally {
    process.off("SIGINT", cancel)
    process.off("SIGTERM", cancel)
    rmSync(temp, { recursive: true, force: true })
  }
}
