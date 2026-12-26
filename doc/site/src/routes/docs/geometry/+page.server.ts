import { guides, sectionId } from "#lib/guides.ts"
import { highlight } from "#lib/highlight.ts"
import examples from "#lib/examples.json"
import type { PageServerLoad } from "./$types"

export const load: PageServerLoad = () => {
  const guide = guides.find(({ name }) => name === "geometry")!
  return {
    title: guide.title,
    summary: guide.summary,
    intro: guide.intro ?? "",
    sections: guide.sections.map((part) => ({
      ...part,
      id: sectionId(part),
      tokens: part.code ? highlight(part.code) : undefined,
      drawing: part.example ? examples.find((entry) => entry.name === part.example) : undefined,
    })),
  }
}
