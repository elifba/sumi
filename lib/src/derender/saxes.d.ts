// saxes 6 declarations have unconstrained generic parameters under strict TypeScript.
declare module "saxes" {
  export class SaxesParser {
    readonly position: number
    constructor(options: { xmlns: true })
    on(
      event: "opentag",
      handler: (tag: { name: string; attributes: Record<string, { name: string; value: string }> }) => void,
    ): void
    on(event: "closetag" | "processinginstruction", handler: () => void): void
    on(event: "comment" | "cdata" | "text", handler: (text: string) => void): void
    write(xml: string): this
    close(): void
  }
}
