import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MplChartNotSaved } from "./mpl-chart-errors.ts";
import type { DrawnMplChart } from "./render-mpl-chart.ts";

/** Paths of the files a chart was written to. */
export interface SavedMplChart {
  readonly pngPath: string;
  /** Path of the SVG, present when the chart has one. */
  readonly svgPath?: string;
}

/** Returns a chart's file name without extension: a slug of its name, then the local time to the millisecond. */
function formatChartFileStem(name: string, time: Date): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/gu, "-").slice(0, 60).replace(/^-|-$/gu, "") || "chart";
  const localTime = new Date(time.getTime() - time.getTimezoneOffset() * 60_000).toISOString();
  return `${slug}-${localTime.slice(0, 23).replace(/[-:.]/gu, "").replace("T", "-")}`;
}

/**
 * Writes a drawn chart to a directory as PNG, and as SVG when it has one.
 *
 * @returns The paths written, or `MplChartNotSaved` when the directory or a file cannot be written.
 */
export function saveMplChart(
  chart: DrawnMplChart,
  directory: string,
  name: string,
  time: Date,
): SavedMplChart | MplChartNotSaved {
  const stem = join(directory, formatChartFileStem(name, time));
  const pngPath = `${stem}.png`;
  const svgPath = `${stem}.svg`;
  try {
    mkdirSync(directory, { recursive: true });
    writeFileSync(pngPath, chart.png);
    if (chart.svg === undefined) return { pngPath };
    writeFileSync(svgPath, chart.svg);
    return { pngPath, svgPath };
  } catch (cause) {
    return new MplChartNotSaved(directory, cause);
  }
}
