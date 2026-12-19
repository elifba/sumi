import type { Document } from "moyo/core";

const marks: Document = <g>{[false, null, <circle r={4} />]}</g>;
void marks;
// @ts-expect-error Intrinsic tags must reject misspelled identifier attributes.
<circle raduis={4} />;
// @ts-expect-error Numeric lengths cannot contain arbitrary strings.
<rect width="wide" />;
