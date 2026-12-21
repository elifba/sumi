import { writeFileSync } from "node:fs"
import { prelude } from "@roktas/sumi"

const declarations = [
  'import * as Sumi from "@roktas/sumi"',
  "declare global {",
  "  export import Geo = Sumi.Geo",
  ...prelude.filter((name) => name !== "Geo").map((name) => `  const ${name}: typeof Sumi.${name}`),
  ...["Canvas", "Grid", "Margin", "Paper"].map((name) => `  type ${name} = Sumi.${name}`),
  "}",
  "",
]
writeFileSync(".local/var/js/build/lib/prelude.d.ts", declarations.join("\n"))
