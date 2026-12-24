import { error } from "@sveltejs/kit"
import { guides, sectionId } from "#lib/guides.ts"
import examples from "#lib/examples.json"
import type { PageServerLoad } from "./$types"

const pages = guides.filter((item) => item.name !== "geometry")
export function entries() {
  return pages.map(({ name }) => ({ topic: name }))
}

export const load: PageServerLoad = ({ params }) => {
  const guide = pages.find((item) => item.name === params.topic)
  if (!guide) error(404, "Unknown guide")
  return {
    ...guide,
    sections: guide.sections.map((part) => ({
      ...part,
      id: sectionId(part),
      drawing: examples.find((item) => item.name === part.example),
    })),
  }
}
