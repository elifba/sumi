import { SaxesParser } from "saxes";
import { fragment } from "./extract.js";
import type { Document, ElementNode } from "../core/index.js";
import { read } from "./read.js";
export { extract } from "./extract.js";
export function include(xml: string, target?: string): ElementNode {
  return fragment(evaluate(xml), target);
}
export { sanitize } from "./sanitize.js";

export function evaluate(input: string): Document {
  return read(input, (xml, reader) => {
    const parser = new SaxesParser({ xmlns: true });
    parser.on("opentag", (tag) =>
      reader.open(tag.name, Object.fromEntries(Object.values(tag.attributes).map((a) => [a.name, a.value]))),
    );
    parser.on("closetag", reader.close);
    parser.on("comment", reader.comment);
    parser.on("cdata", reader.cdata);
    parser.on("text", reader.text);
    parser.on("processinginstruction", () => {
      throw new TypeError("Unsupported processing instruction.");
    });
    parser.write(xml).close();
  });
}
