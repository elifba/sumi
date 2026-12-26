import type { SourceLocation } from "@elifba/sumi/core"

export class Failure extends Error {
  readonly code: string
  readonly exitCode: 2 | 3 | 4 | 5 | 6 | 130
  readonly target?: string
  readonly source?: SourceLocation
  constructor(
    code: string,
    message: string,
    exitCode: Failure["exitCode"] = 2,
    extra: { target?: string; source?: SourceLocation } = {},
  ) {
    super(message)
    this.code = code
    this.exitCode = exitCode
    if (extra.target !== undefined) this.target = extra.target
    if (extra.source !== undefined) this.source = extra.source
  }
}

export function detail(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
