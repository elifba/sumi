import { element, type Dialect } from "../core/index.js"

declare module "../core/vocabulary.js" {
  interface DialectAttributes {
    "inkscape:groupmode"?: "layer" | "group"
    "inkscape:label"?: string
    "sodipodi:insensitive"?: "true" | "false"
  }
}

export function inkscape(): Dialect {
  return {
    name: "inkscape",
    namespaces: {
      inkscape: "http://www.inkscape.org/namespaces/inkscape",
      sodipodi: "http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd",
    },
    attributes: ["inkscape:groupmode", "inkscape:label", "sodipodi:insensitive"],
    layer: ({ name, locked }) => ({
      "inkscape:groupmode": "layer",
      ...(name && { "inkscape:label": name }),
      ...(locked && { "sodipodi:insensitive": "true" }),
    }),
  }
}

const fields = ["format", "title", "creator", "description", "language", "rights", "date"] as const
type Metadata = Partial<Record<(typeof fields)[number] | "type", string>> & {
  node?: "rdf:Description" | "cc:Work"
}

export function rdf(meta: Metadata): Dialect {
  const { node = "rdf:Description" } = meta
  if (node !== "rdf:Description" && node !== "cc:Work") throw new TypeError("Unsupported RDF node.")
  const children = fields.flatMap((key) =>
    meta[key] === undefined ? [] : [element("dc:" + key, { children: meta[key] })],
  )
  return {
    name: "rdf",
    namespaces: {
      rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
      dc: "http://purl.org/dc/elements/1.1/",
      ...(node === "cc:Work" && { cc: "http://creativecommons.org/ns#" }),
    },
    elements: ["rdf:RDF", node, "dc:type", ...fields.map((key) => "dc:" + key)],
    attributes: ["rdf:about", "rdf:resource"],
    metadata: element("metadata", {
      children: element("rdf:RDF", {
        children: element(node, {
          "rdf:about": "",
          children: [
            ...children,
            ...(meta.type !== undefined ? [element("dc:type", { "rdf:resource": meta.type })] : []),
          ],
        }),
      }),
    }),
  }
}
