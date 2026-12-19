import type { Document } from "moyo/core";
import label from "./label.js";
import { param } from "moyo/matrix";

label.render({ position: "right", landscape: true, paper: "a4" });
// @ts-expect-error The default must be one of the declared choices.
param.enum("top", ["left", "right"]);
// @ts-expect-error Render overrides retain the literal choices.
label.render({ position: "top" });
// @ts-expect-error Boolean overrides use JSON booleans.
label.render({ landscape: "false" });

const marks: Document = <g>{[false, null, <circle r={4} />]}</g>;
void marks;
// @ts-expect-error Intrinsic tags must reject misspelled identifier attributes.
<circle raduis={4} />;
// @ts-expect-error Numeric lengths cannot contain arbitrary strings.
<rect width="wide" />;
