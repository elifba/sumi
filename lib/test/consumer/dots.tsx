import type { Document } from "@elifba/sumi/core"

export function Dots({ pitch }: { pitch: number }): Document {
  return (
    <>
      <symbol id="dot">
        <title>Dot</title>
        <circle cx={110} cy={45} r={6} />
      </symbol>
      <g id="dots">
        <use id="dot-1" href="#dot" class="tile-col-1 tile-col-first" />
        <use id="dot-2" href="#dot" class="tile-col-2" x={pitch} />
        <use id="dot-3" href="#dot" class="tile-col-3 tile-col-last" x={2 * pitch} />
      </g>
    </>
  )
}
