export function move(event: KeyboardEvent & { currentTarget: HTMLButtonElement }, i: number) {
  const tabs = event.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>('[role="tab"]')
  const next: Record<string, number> = {
    ArrowDown: i + 1,
    ArrowRight: i + 1,
    ArrowLeft: i - 1,
    ArrowUp: i - 1,
    Home: 0,
    End: tabs.length - 1,
  }
  if (!Object.hasOwn(next, event.key)) return
  event.preventDefault()
  const target = tabs[(next[event.key] + tabs.length) % tabs.length]
  target.focus()
  target.click()
}
