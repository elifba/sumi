import { test } from "node:test"
import { resolve } from "node:path"
import pkg from "#manifest" with { type: "json" }
import { session } from "./mcp.ts"
import { setup } from "./setup.ts"

test("MCP initializes, cancels and preserves typed edits", async (t) => {
  await session(resolve(pkg.bin.sumi), setup(t).cwd, false)
})
