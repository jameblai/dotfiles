import { composeStyles, registerColormapRgba, registerColormaps, registerFonts } from "mpl";
import { allColormaps } from "mpl/colormaps/all";
import { allColormapRgba } from "mpl/colormaps/all.rgba";
import { allFonts } from "mpl/fonts/all";
import { readFileSync } from "node:fs";
import { isJsonObject } from "./decode-mpl-value.ts";
import { cropMplFigure } from "./crop-mpl-figure.ts";
import { layOutMplFigure } from "./lay-out-mpl-figure.ts";
import { MplFigureRejected } from "./mpl-chart-errors.ts";
import type { MplCallRejected } from "./mpl-chart-errors.ts";
import type { MplChartSpec } from "./mpl-chart-spec.ts";
import { replayMplCalls } from "./replay-mpl-calls.ts";

/** Chart drawn by mpl, not written to disk yet. */
export interface DrawnMplChart {
  readonly png: Uint8Array;
  /** SVG text, present when the spec asked for it. */
  readonly svg?: string;
  /** Warnings from matplotlib, such as a character that the fonts lack. */
  readonly warnings: readonly string[];
}

/** Function that draws a chart spec, or returns why mpl refused it. */
export type MplChartRenderer = (spec: MplChartSpec) => DrawnMplChart | MplFigureRejected | MplCallRejected;

/**
 * Runs synchronous drawing code while collecting what mpl passes to console.warn, which would print over pi's screen.
 *
 * **Gotchas**
 *
 * mpl reports a missing character only the first time it meets it in a process.
 */
function collectMplWarnings<T>(warnings: string[], draw: () => T): T {
  const { warn } = console;
  console.warn = (message: unknown) => void warnings.push(String(message));
  try {
    return draw();
  } finally {
    console.warn = warn;
  }
}

interface MplChartTheme {
  /** Style sheet text: the shared layout, then the theme's colours. */
  readonly style: string;
  /** Every rc value under the theme, matplotlib's defaults included. */
  readonly rcValues: ReadonlyMap<string, unknown>;
}

function readMplChartTheme(name: string): MplChartTheme {
  const style = ["catppuccin-layout", `catppuccin-${name}`]
    .map((file) => readFileSync(new URL(`./${file}.mplstyle`, import.meta.url), "utf8")).join("\n");
  const rcValues = composeStyles([{ kind: "text", text: style }]);
  if (!rcValues.ok) throw new Error(`Chart theme ${name} is broken: ${rcValues.error}`);
  return { style, rcValues: rcValues.value };
}

// Styles store colours without the "#" that keyword arguments need.
const toMplColor = (value: unknown): unknown =>
  typeof value === "string" && /^[0-9a-f]{6}(?:[0-9a-f]{2})?$/iu.test(value) ? `#${value}` : value;

/**
 * tight_layout pads in font sizes: half an inch around the chart at 9pt, and matplotlib's default gap between subplots.
 * cropMplFigure sets the final margin. This one is room for text, which tight_layout ignores.
 */
const evenMarginPads = { pad: 4, h_pad: 1.08, w_pad: 1.08 };

const edgeWarning = "Something reaches the edge of the figure and may be cut off. " +
  "Make room for it, such as with set_xlim or set_ylim for text beside bars, and render the chart again.";

/**
 * Creates the function that draws charts in Catppuccin, after giving mpl its fonts and colormaps.
 *
 * @throws {Error} When a theme file next to this module is missing or broken.
 */
export function createMplChartRenderer(): MplChartRenderer {
  registerFonts(...allFonts);
  registerColormaps(...allColormaps);
  registerColormapRgba(...allColormapRgba);
  const themes = {
    macchiato: readMplChartTheme("macchiato"),
    latte: readMplChartTheme("latte"),
  } satisfies Record<NonNullable<MplChartSpec["theme"]>, MplChartTheme>;

  return (spec) => {
    const theme = themes[spec.theme ?? "macchiato"];
    const rcValues = new Map([...theme.rcValues, ...Object.entries(spec.rc ?? {})].map(([key, value]) => [key, toMplColor(value)]));
    const layoutCall = spec.calls.findLast(([method]) => method === "fig.tight_layout" || method === "fig.subplots_adjust");
    // mpl fixes these labels to the figure's edge, so a wide margin would only push the Axes away from them.
    const hasFigureLabel = spec.calls.some(([method]) => method === "fig.suptitle" || method === "fig.supxlabel" || method === "fig.supylabel");
    const warnings: string[] = [];
    return collectMplWarnings(warnings, () => {
      const replayed = replayMplCalls(spec, theme.style, rcValues);
      if (replayed instanceof Error) return replayed;
      const { figure, requests } = replayed;
      const defaultPads = hasFigureLabel ? {} : evenMarginPads;
      const [layoutMethod, , ownPads] = layoutCall ?? [];
      const pads = layoutMethod === "fig.tight_layout" && isJsonObject(ownPads) ? ownPads : defaultPads;
      try {
        layOutMplFigure(figure, requests, rcValues, () => {
          if (layoutMethod !== "fig.subplots_adjust") figure.tight_layout(pads);
        });
        const { png, cropSvg, touchesEdge } = cropMplFigure(figure, spec.scale ?? 2);
        if (touchesEdge) warnings.push(edgeWarning);
        return { png, ...(spec.svg && { svg: cropSvg(figure.toSVG()) }), warnings };
      } catch (cause) {
        return new MplFigureRejected("draw-figure", cause);
      }
    });
  };
}
