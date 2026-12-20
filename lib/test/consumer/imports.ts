import { evaluate } from "@roktas/sumi/derender"
import { exportSVG } from "@roktas/sumi/core"

export const sample = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!--source-->
<svg width="60mm" height="60mm" viewBox="0 0 60 60" xmlns="http://www.w3.org/2000/svg" xmlns:_="urn:test" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd">
<style><![CDATA[#Draw .plane {fill: red !important; stroke: blue;}]]></style>
<g id="Draw" style="display:none">
  <path id="ENTR" class="plane" d="M1 0 C0 1 4 2 3 2" style="fill:black" _:width="21.010" sodipodi:nodetypes="cc"/>
  <g id="ZIGS"><use href="#ENTR"/><use href="#ENTR" x="1"/></g>
  <g id="ZIGZ" transform="translate(0 1)"><use id="ZIGZ.first" href="#ZIGS"/><use href="#ZIGS" x="2"/></g>
</g>
<text aria-label="&quot;} {invalid()}">{invalid()} &lt;script&gt;</text>
<text>A &amp; B <tspan> <![CDATA[<&>]]> </tspan> C</text>
</svg>`
export const unsafe = [
  '<!DOCTYPE svg [<!ENTITY x "xx">]><svg>&x;</svg>',
  "<svg><script>alert(1)</script></svg>",
  '<svg onload="hello"/>',
  '<svg><use href="data:image/svg+xml,bad"/></svg>',
  "<svg><metadata><foreignObject/></metadata></svg>",
  "<svg><animate/></svg>",
  '<svg xmlns="urn:bad"/>',
  '<svg><path sodipodi:nodetypes="cc"/></svg>',
  '<svg><g xml:base="https://invalid/"/></svg>',
  "<svg><style>g {fill:url(https://invalid)}</style></svg>",
  '<svg><style>@import "external.css";</style></svg>',
  '<svg><g style="fill:u\\72l(x)"/></svg>',
  '<svg><g style="fill:var(--ink)"/></svg>',
  '<svg><g fill="url(&#104;ttps://invalid)"/></svg>',
  '<svg><path key="a"/></svg>',
  "<svg><!--x--></svg><!--y-->",
  '<?xml-stylesheet href="x"?><svg/>',
  "<svg><g></svg>",
  '<svg><g id="g"><use href="#g"/></g></svg>',
  '<svg><defs><mask id="m"><g style="mask:url(#m)"/></mask></defs></svg>',
  '<svg><g id="x"/><g id="x"/></svg>',
  "<svg><style>.x {fill:url(#missing)}</style></svg>",
  '<svg><use href="#missing"/></svg>',
  "<svg>" + "<g>".repeat(100) + "</g>".repeat(100) + "</svg>",
  '<svg><g id="x0"/>' +
    Array.from({ length: 18 }, (_, i) => `<g id="x${i + 1}"><use href="#x${i}"/><use href="#x${i}"/></g>`).join("") +
    "</svg>",
]
export function roundtrip(input: string): string {
  return exportSVG(evaluate(input))
}
export function rejected(): boolean[] {
  return unsafe.map((input) => {
    try {
      evaluate(input)
      return false
    } catch {
      return true
    }
  })
}
