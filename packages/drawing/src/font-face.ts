import { exportFontFamily } from "@axonometric/contracts";

import { boldBase64, regularBase64 } from "./font-data.ts";

const faceOf = (weight: number, base64: string) =>
  `@font-face{font-family:${exportFontFamily};font-weight:${weight};src:url(data:font/woff2;base64,${base64})}`;

export const fontFaceCss = `${faceOf(400, regularBase64)}${faceOf(700, boldBase64)}`;
