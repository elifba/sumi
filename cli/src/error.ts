export class Failure extends Error {
  readonly code: string;
  readonly exitCode: 2 | 3 | 4 | 5 | 6 | 130;
  constructor(code: string, message: string, exitCode: Failure["exitCode"] = 2) {
    super(message);
    this.code = code;
    this.exitCode = exitCode;
  }
}

export function detail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
