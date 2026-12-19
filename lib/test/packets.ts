import { readFileSync } from "node:fs";

const spec = readFileSync("doc/spec/protocol.md", "utf8");
const chapter = spec.slice(spec.indexOf("\n## Wire examples"), spec.indexOf("\n## CLI and MCP surface"));
export const packets = Array.from(chapter.matchAll(/```json\n([\s\S]*?)\n```/g), ([, json]) => JSON.parse(json ?? ""));
