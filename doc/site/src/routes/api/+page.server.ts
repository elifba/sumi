import { context, groupCode, summaries, reference } from "#lib/reference.ts"
import { highlight } from "#lib/highlight.ts"
import type { PageServerLoad } from "./$types"

export const load: PageServerLoad = () => {
  const sorted = reference
    .toSorted((a, b) => a.name.localeCompare(b.name, "en"))
    .map((item) => ({ ...item, tokens: highlight(item.usage) }))
  const letters = Object.entries(Object.groupBy(sorted, (item) => item.name[0].toUpperCase())).map(
    ([letter, entries]) => [letter, entries ?? []] as const,
  )
  const topics = (Object.entries(summaries) as [keyof typeof summaries, string][]).map(([task, summary]) => ({
    task,
    summary,
    tokens: groupCode[task] ? highlight(groupCode[task]!) : undefined,
    entries: sorted.filter((item) => item.task === task).map(({ name }) => ({ name })),
  }))
  return {
    contextTokens: highlight(context),
    topics,
    letters,
  }
}
