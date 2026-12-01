export const palette = {
  dark: {
    face: "#2a2920",
    faceOff: "#232219",
    ink: "#e6dfbe",
    muted: "#6e6b54",
    paper: "#1e1d15",
  },
  light: {
    face: "#efe9cc",
    faceOff: "#eae3c4",
    ink: "#17170f",
    muted: "#8e8a70",
    paper: "#e6dfbe",
  },
} as const;

/**
 * The dash patterns the drawing uses, as SVG `stroke-dasharray` values. The
 * page and every exported file draw them from here.
 */
export const dashes = {
  /** A planned structure's outline. */
  planned: "4 3",
  /** The faint stretch of a hop drawn over a box. */
  hidden: "4 3",
  /** An external structure's outer ring in the Iso view. */
  ring: "4 3",
  /** The pulsing ring round a newly revealed structure in the Iso view. */
  fresh: "5 4",
} as const;

/**
 * How strongly the parts outside the spotlight are drawn, as SVG `opacity`
 * values. The page and every exported file take them from here.
 */
export const fadedOpacity = {
  /** A hop's line, arrowhead, bend marks and label. */
  line: 0.25,
  /** A structure, with its name tag and code chip. */
  structure: 0.5,
} as const;

export const whiteBackground = "#ffffff";

export const exportFontFamily = "Liberation Mono";

export const exportFontStack = `"${exportFontFamily}", ui-monospace, Menlo, Consolas, monospace`;
