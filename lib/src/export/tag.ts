import { convertUnit, type Canvas } from "../canvas/index.js";
import { element } from "../core/index.js";

// Each pair is an (x,y) pen position in points on an 8 pt em. Spaces lift the pen.
const glyphs: Readonly<Record<string, string>> = {
  M: "0600234046",
  " ": "",
  0: "103041453616050110 0541",
  1: "112026 0636",
  2: "0110304142230646",
  3: "013041423323 334445361605",
  4: "36300444",
  5: "400003334445361605",
  6: "413010010516364544331303",
  7: "004016",
  8: "103041423313020110 1304051636454433",
  9: "05364541301001021343",
  a: "0212324346 441405163645",
  b: "0006 0312324345361605",
  c: "4332120305163645",
  d: "4046 4332120305163645",
  e: "04444332120305163645",
  f: "16112040 0333",
};

export function label(canvas: Canvas, tag: string) {
  if (!/^M1 [0-9a-f]{16}$/.test(tag)) throw new TypeError("Invalid Proof tag.");
  const strokes = Array.from(tag).flatMap((character, i) =>
    (glyphs[character] ?? "")
      .split(" ")
      .filter(Boolean)
      .map((stroke) =>
        Array.from(stroke.matchAll(/(\d)(\d)/g), ([, x, y]) => ({ x: i * 6 + Number(x), y: Number(y) })),
      ),
  );
  const pt = convertUnit(1, "pt", "mm");
  const span = Math.max(...strokes.flat().map(({ x }) => x));
  return {
    width: (span + 0.8) * pt,
    height: 6.8 * pt,
    draw(x: number, y: number) {
      const d = strokes
        .map((line) =>
          line
            .map(
              (p, i) =>
                (i ? "L" : "M") + (x + canvas.toUnit(p.x - span / 2, "pt")) + " " + (y + canvas.toUnit(p.y - 3, "pt")),
            )
            .join(" "),
        )
        .join(" ");
      return element("path", {
        d,
        fill: "none",
        stroke: "black",
        "stroke-width": canvas.toUnit(0.8, "pt"),
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
        "stroke-dasharray": [0, 0],
      });
    },
  };
}
