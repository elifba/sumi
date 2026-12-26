import { extname } from "node:path"
import { parseArgs } from "node:util"
import { Paper } from "@elifba/sumi/canvas"
import { Failure, detail } from "./error.js"

export type Options = {
  jsonEdits: boolean
  input: string
  output: string | undefined
  precision: number | undefined
  overwrite: boolean
  style?: Readonly<Record<string, string>>
  params: Readonly<Record<string, string>>
  profile: string | undefined
  proof: boolean
  paper?: Paper
  crop?: { x: number; y: number; width: number; height: number; zoom: number }
  format: "svg" | "png"
  query: string | undefined
  variantId?: string
  matrix: boolean
  fix: boolean
  sequence: boolean
  second?: string
  baseline?: string
  locks: readonly string[]
  checks: readonly string[]
  policy?: string
  target?: string
  keep?: "ids"
}

function invalid(message: string): never {
  throw new Failure("invalid-flag", message)
}

export function parse(command: string, args: string[], mode?: { jsonl: boolean; batch: boolean }): Options {
  try {
    const jsonEdits = process.env.SUMI_MCP_CHILD === "1"
    delete process.env.SUMI_MCP_CHILD
    if (args.some((arg) => arg.includes("\0"))) invalid("Arguments cannot contain NUL.")
    const { values, positionals, tokens } = parseArgs({
      args,
      allowPositionals: true,
      tokens: true,
      options: {
        overwrite: { type: "boolean" },
        output: { type: "string" },
        save: { type: "boolean" },
        jsonl: { type: "boolean" },
        format: { type: "string" },
        precision: { type: "string" },
        style: { type: "string", multiple: true },
        set: { type: "string", multiple: true },
        variant: { type: "string" },
        matrix: { type: "boolean" },
        fix: { type: "boolean" },
        sequence: { type: "boolean" },
        baseline: { type: "string" },
        lock: { type: "string", multiple: true },
        policy: { type: "string" },
        checks: { type: "string", multiple: true },
        profile: { type: "string" },
        proof: { type: "boolean" },
        paper: { type: "string" },
        crop: { type: "string" },
        target: { type: "string" },
        keep: { type: "string" },
      },
    })
    if (mode) {
      mode.jsonl = command !== "derender" && !!values.jsonl
      mode.batch = command === "diff" ? !!values.sequence : command !== "derender" && !!values.matrix
    }
    const seen = new Set<string>()
    for (const token of tokens)
      if (token.kind === "option") {
        if (!["set", "style", "checks", "lock"].includes(token.name) && seen.has(token.name))
          invalid(`Duplicate --${token.name}.`)
        seen.add(token.name)
      }
    const [operand, query] = positionals
    let crop
    if (values.crop !== undefined) {
      if (command !== "render" || values.proof) invalid("Use --crop with render and without --proof.")
      const parts = values.crop.split(",").map((token) => numeric(token.trim()))
      const [x, y, width, height, zoom = 1] = parts
      if (
        parts.length > 5 ||
        !parts.every(Number.isFinite) ||
        x === undefined ||
        y === undefined ||
        !width ||
        width < 0 ||
        !height ||
        height < 0 ||
        zoom <= 0
      )
        invalid("Use --crop x,y,width,height[,zoom] with positive dimensions and zoom.")
      crop = { x, y, width, height, zoom }
    }
    if (values.proof && command !== "render") invalid("Use --proof with render.")
    let paper
    if (values.paper !== undefined) {
      if (!values.proof) invalid("Use --paper with render --proof.")
      paper = Object.values(Paper).find((preset) => preset.name === values.paper)
      if (!paper) invalid("Expected a Paper preset for --paper.")
    }
    if (values.fix && (command !== "verify" || (values.matrix && values.output !== undefined)))
      invalid("Use --fix with verify. Omit --output for Matrix repairs.")
    if (values.fix && operand && /\.svg$/i.test(operand))
      throw new Failure("invalid-input", "Cannot repair an external SVG.")
    if (command === "diff") {
      if (["variant", "matrix", "profile", "set", "style", "format", "precision"].some((key) => seen.has(key)))
        invalid("Unsupported diff flag.")
      if (
        !operand ||
        positionals.length > 2 ||
        Number(query !== undefined) + Number(values.sequence ?? false) + Number(values.baseline !== undefined) !== 1
      )
        invalid("Supply a second input, --baseline, or --sequence.")
      if (values.sequence && values.lock?.some((key) => !/^[/#]/.test(key)))
        throw new Failure("invalid-input", "Sequence Locks must select unscoped elements.")
    } else {
      if (values.sequence) invalid("Use --sequence with diff.")
      if (command !== "verify" && (values.baseline !== undefined || values.lock))
        invalid("Use --baseline and --lock with verify or diff.")
      if (values.baseline !== undefined && !values.lock) invalid("Use --baseline with --lock on verify.")
      if (values.lock && values.baseline === undefined)
        throw new Failure("missing-baseline", "Supply a baseline for the Lock.")
      if (values.matrix && values.lock?.some((key) => /^[/#]/.test(key)))
        throw new Failure("invalid-input", "Specify a cell ID for each Matrix Lock.")
    }
    if (
      values.baseline === "" ||
      values.baseline === "-" ||
      (command === "diff" && !values.sequence && query === "") ||
      (command !== "derender" && positionals.includes("-")) ||
      values.lock?.some((key) => !key.trim())
    )
      throw new Failure("invalid-input", "Expected a file path or a Lock target.")
    if (command !== "verify" && (values.policy !== undefined || values.checks))
      invalid("Use --checks and --policy with verify.")
    if (
      values.policy !== undefined &&
      !["print", "plotter", "laser"].includes(values.policy) &&
      !/\.(ts|js)$/.test(values.policy)
    )
      invalid("Expected a built-in Policy or a .ts or .js file.")
    if (values.checks?.some((path) => !/\.json$/i.test(path))) invalid("Expected a JSON Check file.")
    if (
      command === "inspect" &&
      query === "preamble" &&
      (values.matrix || values.variant !== undefined || values.set || values.style || values.profile !== undefined)
    )
      invalid("File documentation does not accept a selection or overrides.")
    if (command === "inspect" && query === "excluded") {
      if (values.matrix || values.variant !== undefined || values.style)
        invalid("Excluded inspection does not accept --matrix, --variant, or --style.")
      if (operand && /\.(json|svg)$/i.test(operand))
        throw new Failure("invalid-input", "Expected a parametric Drawing or Matrix.")
    }
    if (values.matrix) {
      if (command === "svgx" || command === "derender" || values.variant !== undefined || query === "matrix")
        invalid("Unsupported --matrix combination.")
      if (operand && /\.(json|svg)$/i.test(operand)) throw new Failure("invalid-input", "Expected a Matrix source.")
    }
    if (command === "inspect" && query === "matrix" && (values.set || values.style || values.profile !== undefined))
      invalid("Matrix metadata does not accept overrides.")
    if (values.variant !== undefined) {
      if (command === "derender" || query === "matrix") invalid("Unsupported --variant flag.")
      if (operand && /\.(json|svg)$/i.test(operand))
        throw new Failure("invalid-input", "Cannot select a cell from this input.")
      if (!operand && !/\.json$/i.test(values.variant))
        throw new Failure("invalid-input", "Use --variant FILE.json without a positional input.")
    }
    const input = operand ?? values.variant
    if (!input || positionals.length > (command === "inspect" || command === "diff" ? 2 : 1))
      invalid("Expected one input.")
    if (command === "derender") {
      if (["set", "style", "profile", "precision", "format", "jsonl"].some((name) => seen.has(name)))
        invalid("Unsupported derender flag.")
      if (values.keep !== undefined && values.keep !== "ids") invalid("Use --keep ids.")
      if (input !== "-" && !/\.svg$/i.test(input))
        throw new Failure("invalid-input", "Expected an SVG file or standard input.")
    } else if (values.target !== undefined || values.keep !== undefined)
      invalid("Use --target and --keep with derender.")
    if ((command === "inspect" || command === "verify") && values.format !== undefined)
      invalid("Unsupported " + command + " flag.")
    function assignments(flag: "set" | "style") {
      const params = new Map<string, string>()
      for (const entry of values[flag] ?? []) {
        const split = entry.indexOf("=")
        if (split < 1) invalid(`Expected --${flag} name=value.`)
        const key = entry.slice(0, split)
        if (params.has(key)) invalid(`Duplicate ${flag === "set" ? "Param" : "Style"} ${key}.`)
        params.set(key, entry.slice(split + 1))
      }
      return Object.fromEntries(params)
    }
    if (values.save && (command !== "svgx" || values.output !== undefined))
      invalid("Use --save only with svgx and without --output.")
    if (values.save && (values.variant !== undefined || /\.json$/i.test(input)))
      invalid("Use --save only with a Drawing.")
    if (values.jsonl && command === "svgx") invalid("Use --jsonl with a machine command.")
    if (values.output === "" || values.output === "-") invalid("Specify an output path.")
    const suffix = extname(input)
    let output = values.output
    if (values.overwrite && !values.save && !output) invalid("Set an output before --overwrite.")
    const extension = output && !values.matrix ? extname(output).slice(1).toLowerCase() : ""
    const inferred =
      (command === "render" || command === "svgx") && ["svg", "png", "pdf"].includes(extension) ? extension : undefined
    const format = values.format ?? inferred ?? "svg"
    if ((format !== "svg" && format !== "png" && format !== "pdf") || (inferred && format !== inferred))
      invalid("Invalid or conflicting format.")
    if (values.save) output = input.slice(0, input.length - suffix.length) + "." + format
    const precision = values.precision
    if (precision !== undefined && (!/^\d+$/.test(precision) || Number(precision) > 100))
      invalid("Precision must be an integer from 0 to 100.")
    if (format !== "svg" && !output) invalid("Specify an output for PNG or PDF.")
    if (format === "pdf") throw new Failure("backend-unavailable", "No PDF encoder is available.", 6)
    return {
      input,
      ...(crop && { crop }),
      ...(paper && { paper }),
      format,
      checks: values.checks ?? [],
      ...(values.policy !== undefined && { policy: values.policy }),
      matrix: values.matrix ?? false,
      fix: values.fix ?? false,
      sequence: values.sequence ?? false,
      ...(command === "diff" && query !== undefined && { second: query }),
      ...(values.baseline !== undefined && { baseline: values.baseline }),
      locks: values.lock ?? [],
      ...(operand && values.variant !== undefined && { variantId: values.variant }),
      jsonEdits,
      params: assignments("set"),
      ...(values.style && { style: assignments("style") }),
      profile: values.profile,
      proof: values.proof ?? false,
      ...(values.target !== undefined && { target: values.target }),
      ...(values.keep === "ids" && { keep: values.keep }),
      query: command === "inspect" ? query : undefined,
      output,
      precision: precision === undefined ? undefined : Number(precision),
      overwrite: values.overwrite ?? false,
    }
  } catch (error) {
    if (error instanceof Failure) throw error
    invalid(detail(error))
  }
}

export function numeric(text: string | undefined) {
  return text && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text) ? Number(text) : NaN
}
