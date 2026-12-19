import { writeFileSync } from "node:fs";
import { prelude } from "moyo";

const declarations = [
  'import type * as Moyo from "moyo";',
  "declare global {",
  ...prelude.map((name) => `  const ${name}: typeof Moyo.${name};`),
  ...["Canvas", "Grid", "Margin", "Paper"].map((name) => `  type ${name} = Moyo.${name};`),
  "}",
  "",
];
writeFileSync(".local/var/js/build/lib/prelude.d.ts", declarations.join("\n"));
