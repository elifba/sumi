import { error } from "@sveltejs/kit"
import examples from "#lib/examples.json"
import type { PageServerLoad } from "./$types"

export function entries() {
  return examples.map(({ name }) => ({ name }))
}
export const load: PageServerLoad = ({ params }) => {
  const example = examples.find(({ name }) => name === params.name)
  if (!example) error(404, "Unknown example")
  return example
}
