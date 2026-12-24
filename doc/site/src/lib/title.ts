export function title(name: string) {
  if (name === "bezier") return "Bézier"
  return name.charAt(0).toUpperCase() + name.slice(1)
}
