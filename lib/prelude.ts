import { writeFileSync } from "node:fs"
import { prelude } from "@roktas/sumi"

const declarations = [
  'import type * as Sumi from "@roktas/sumi"',
  "declare global {",
  ...prelude.map((name) => `  const ${name}: typeof Sumi.${name}`),
  ...["Canvas", "Grid", "Margin", "Paper"].map((name) => `  type ${name} = Sumi.${name}`),
  "}",
  "",
]
writeFileSync(".local/var/js/build/lib/prelude.d.ts", declarations.join("\n"))
