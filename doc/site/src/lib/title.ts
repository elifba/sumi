export function title(name: string) {
  if (name === "bezier") return "Bézier"
  return name[0].toUpperCase() + name.slice(1)
}
