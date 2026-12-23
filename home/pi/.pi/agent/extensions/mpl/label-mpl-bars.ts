import type { Artist, Axes } from "mpl";
import type { MplCall } from "./decode-mpl-value.ts";
import { parseMplNumberFormat } from "./format-mpl-number.ts";
import { MplCallInvalid } from "./mpl-chart-errors.ts";

type BarArtist = Extract<Artist, { kind: "bar" }>;

/** Space that a label needs past the end of its bar, along the value axis. */
export interface BarLabelRoom {
  /** Value at the end of the bar. */
  readonly end: number;
  /** Whether the label sits on the low side of the end, as for a negative bar. */
  readonly below: boolean;
  readonly points: number;
}

/** Bars that bar_label has labelled. */
export interface LabelledMplBars {
  readonly axes: Axes;
  readonly bars: BarArtist;
  /** Empty when the labels sit inside the bars. */
  readonly room: readonly BarLabelRoom[];
}

// Average advance of Inter's digits and letters, rounded up. mpl does not export its text measurement.
const characterWidth = 0.6;
const lineHeight = 1.25;
// Points between a label and the edge of the Axes.
const spareRoom = 2;

/**
 * Draws matplotlib's bar_label, which mpl lacks, on the last bars of the Axes.
 *
 * **Details**
 *
 * As in matplotlib, "edge" labels show where the bar ends, so on stacked bars they show the running total, and "center"
 * labels show the bar's own length. The first argument is a format or a list of labels.
 */
export function labelMplBars(
  axes: Axes,
  { args, kwargs }: MplCall,
  rcValues: ReadonlyMap<string, unknown>,
): LabelledMplBars | MplCallInvalid {
  const { labels: namedLabels, fmt = "{}", label_type = "edge", padding = 4, ...textOptions } = kwargs;
  const [labels = namedLabels ?? fmt, ...extra] = args;
  const bars = axes.artists.findLast((artist) => artist.kind === "bar");
  if (bars === undefined) return new MplCallInvalid("it labels the last bars on the current Axes, which has none");
  if (extra.length > 0) return new MplCallInvalid("it takes one argument, a number format or a list of labels");
  if (label_type !== "edge" && label_type !== "center") return new MplCallInvalid('label_type must be "edge" or "center"');
  if (typeof padding !== "number") return new MplCallInvalid("padding must be a number of points");
  if (Array.isArray(labels) && labels.length !== bars.x.length) {
    return new MplCallInvalid(`there are ${labels.length} labels for ${bars.x.length} bars`);
  }
  const format = Array.isArray(labels) ? undefined : parseMplNumberFormat(labels);
  if (format instanceof MplCallInvalid) return format;

  const isVertical = bars.orientation === "vertical";
  const [starts, lengths, sides, thicknesses] = isVertical ? [bars.y, bars.h, bars.x, bars.w] : [bars.x, bars.w, bars.y, bars.h];
  const isCentred = label_type === "center";
  const fontSize = typeof textOptions["fontsize"] === "number" ? textOptions["fontsize"] : Number(rcValues.get("font.size"));
  const color = rcValues.get(isCentred ? "figure.facecolor" : "text.color");
  const room: BarLabelRoom[] = [];

  for (const [index, length] of lengths.entries()) {
    const end = (starts[index] ?? 0) + length;
    const text = Array.isArray(labels) ? String(labels[index] ?? "") : format?.(isCentred ? length : end) ?? "";
    // A gap in the data has no bar.
    if (!Number.isFinite(end) || text === "" || text === "NaN") continue;
    const below = length < 0;
    const along = isCentred ? end - length / 2 : end;
    const across = (sides[index] ?? 0) + (thicknesses[index] ?? 0) / 2;
    const offset = isCentred ? 0 : below ? -padding : padding;
    axes.annotate(text, isVertical ? [across, along] : [along, across], {
      xytext: isVertical ? [0, offset] : [offset, 0],
      textcoords: "offset points",
      ha: isVertical || isCentred ? "center" : below ? "right" : "left",
      va: !isVertical || isCentred ? "center" : below ? "top" : "bottom",
      color,
      ...textOptions,
    });
    const lines = text.split("\n");
    const size = isVertical ? lines.length * lineHeight : Math.max(...lines.map((line) => line.length)) * characterWidth;
    if (!isCentred) room.push({ end, below, points: padding + size * fontSize + spareRoom });
  }
  return { axes, bars, room };
}
