import { writeFileSync } from "node:fs"
import { prelude } from "@elifba/sumi"

const declarations = [
  '/// <reference path="./assets.d.ts" />',
  'import * as Sumi from "@elifba/sumi"',
  "declare global {",
  "  export import G = Sumi.G",
  ...prelude.filter((name) => name !== "G").map((name) => `  const ${name}: typeof Sumi.${name}`),
  ...["Canvas", "Grid", "Margin", "Paper", "Path", "Ruler", "Scene"].map((name) => `  type ${name} = Sumi.${name}`),
  "}",
  "",
]
writeFileSync(".local/var/js/build/lib/prelude.d.ts", declarations.join("\n"))
writeFileSync(
  ".local/var/js/build/lib/assets.d.ts",
  'declare module "*.svg" { const xml: string; export default xml }\n',
)
