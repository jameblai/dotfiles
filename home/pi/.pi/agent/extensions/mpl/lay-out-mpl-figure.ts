import type { Axes, Axis, AxisMeta, Figure } from "mpl";
import type { MplCall } from "./decode-mpl-value.ts";
import type { MplNumberFormatter } from "./format-mpl-number.ts";
import type { LabelledMplBars } from "./label-mpl-bars.ts";

type AxisName = "x" | "y";
type MplCallArguments = Pick<MplCall, "args" | "kwargs">;

/** What the calls of a chart leave until the figure is laid out, because it depends on measurements. */
export interface MplLayoutRequests {
  /** Host of each twin Axes. */
  readonly twinHosts: Map<Axes, Axes>;
  /** Last set_title of each Axes. */
  readonly titles: Map<Axes, MplCallArguments>;
  readonly subtitles: Map<Axes, string>;
  /** Legends that go above the plot, because the call did not place them. */
  readonly legends: Map<Axes, MplCall["kwargs"]>;
  readonly tickFormats: Map<Axis, { readonly axes: Axes; readonly name: AxisName; readonly format: MplNumberFormatter }>;
  readonly labelledBars: LabelledMplBars[];
  /** Axes whose grid the calls set. */
  readonly griddedAxes: Set<Axes>;
}

/** Creates the empty requests of a chart whose calls have not run. */
export const createMplLayoutRequests = (): MplLayoutRequests => ({
  twinHosts: new Map(),
  titles: new Map(),
  subtitles: new Map(),
  legends: new Map(),
  tickFormats: new Map(),
  labelledBars: [],
  griddedAxes: new Set(),
});

function measureAxes(figure: Figure, axes: Axes) {
  figure.toScene();
  const meta = figure.meta[figure.axes.indexOf(axes)];
  if (meta === undefined) throw new Error("the Axes is not on the figure");
  const { x0, x1, yTop, yBot } = meta.frame.box;
  const toPoints = (pixels: number) => (pixels * 72) / figure.dpi;
  const legend = meta.legend.kind === "some" ? meta.legend.value : undefined;
  return {
    x: meta.x,
    y: meta.y,
    width: toPoints(x1 - x0),
    height: toPoints(yBot - yTop),
    legendWidth: legend === undefined ? 0 : toPoints(legend.x1 - legend.x0),
    legendHeight: legend === undefined ? 0 : toPoints(legend.bottom - legend.top),
  };
}

const valueAxisName = ({ bars }: LabelledMplBars): AxisName => (bars.orientation === "vertical" ? "y" : "x");
const getAxis = (axes: Axes, name: AxisName): Axis => (name === "x" ? axes.xaxis : axes.yaxis);

/** Hides the value axis where every bar has its value beside it, and nothing else needs the axis. */
function hideLabelledAxes(figure: Figure, { labelledBars, tickFormats, griddedAxes }: MplLayoutRequests): void {
  const labelled = new Set<unknown>(labelledBars.map(({ bars }) => bars));
  for (const entry of labelledBars) {
    const name = valueAxisName(entry);
    const axis = getAxis(entry.axes, name);
    const sharing = figure.axes.filter((axes) => getAxis(axes, name) === axis);
    const isNeeded = axis.ticks.kind === "fixed" || axis.units.kind !== "numeric" || tickFormats.has(axis) ||
      sharing.some((axes) =>
        griddedAxes.has(axes) ||
        axes.artists.some((artist) => artist.kind !== "text" && artist.kind !== "annotation" && !labelled.has(artist))
      );
    if (isNeeded) continue;
    for (const axes of sharing) {
      axes.grid(false);
      if (name === "x") axes.spines.bottom.set_visible(false);
    }
    if (name === "x") entry.axes.set_xticks([]);
    else entry.axes.set_yticks([]);
  }
}

/** Widens automatic limits until the labels past the ends of the bars fit in the Axes. */
function makeRoomForBarLabels(figure: Figure, labelledBars: readonly LabelledMplBars[]): void {
  for (const [axis, entries] of Map.groupBy(labelledBars, (entry) => getAxis(entry.axes, valueAxisName(entry)))) {
    if (axis.limits.kind === "fixed" || axis.scale.kind !== "linear") continue;
    let limits: { low: number; high: number; axes: Axes; name: AxisName; inverted: boolean } | undefined;
    for (const entry of entries) {
      const name = valueAxisName(entry);
      const measured = measureAxes(figure, entry.axes);
      const [from, to] = measured[name].lim;
      const length = name === "x" ? measured.width : measured.height;
      let { low, high } = limits ?? { low: Math.min(from, to), high: Math.max(from, to) };
      for (const { end, below, points } of entry.room) {
        // A label longer than half the axis would squash the bars; the edge warning covers it.
        const scale = 1 / (1 - Math.min(points / length, 0.5));
        if (below) low = Math.min(low, high - (high - end) * scale);
        else high = Math.max(high, low + (end - low) * scale);
      }
      limits = { low, high, axes: entry.axes, name, inverted: from > to };
    }
    if (limits === undefined) continue;
    const { low, high, axes, name, inverted } = limits;
    const pair = inverted ? [high, low] : [low, high];
    if (name === "x") axes.set_xlim(pair);
    else axes.set_ylim(pair);
  }
}

function formatTicks(figure: Figure, { tickFormats }: MplLayoutRequests): void {
  for (const { axes, name, format } of tickFormats.values()) {
    const { ticks, lim }: AxisMeta = measureAxes(figure, axes)[name];
    const [low, high] = [Math.min(...lim), Math.max(...lim)];
    const slack = (high - low) * 1e-9;
    const visible = ticks.filter((tick) => tick >= low - slack && tick <= high + slack);
    const labels = visible.map(format);
    if (name === "x") axes.set_xticks(visible, labels);
    else axes.set_yticks(visible, labels);
  }
}

// Points between the plot, the legend, the subtitle and the title.
const legendGap = 5;
const titleGapOverLegend = 4;
const titleGapOverSubtitle = 7;
const maxLegendColumns = 8;

type HeaderStyle = (key: string) => number;

/** Puts a legend in as few rows as fit above the plot, and returns its height in points. */
function placeLegendAbove(
  figure: Figure,
  axes: Axes,
  { ncol, ncols = ncol, ...options }: MplCall["kwargs"],
  { side, maxWidthShare, readStyle }: { side: "left" | "right"; maxWidthShare: number; readStyle: HeaderStyle },
): number {
  const { width, height } = measureAxes(figure, axes);
  const { fontsize } = options;
  const inset = (readStyle("legend.borderpad") * (typeof fontsize === "number" ? fontsize : readStyle("legend.fontsize"))) / width;
  const draw = (columns: unknown) => {
    axes.legend({
      ...options,
      ncols: columns,
      loc: `lower ${side}`,
      bbox_to_anchor: [side === "left" ? -inset : 1 + inset, 1 + legendGap / height],
      borderaxespad: 0,
    });
    return measureAxes(figure, axes);
  };
  if (ncols !== undefined) return draw(ncols).legendHeight;
  let columns = maxLegendColumns;
  let measured = draw(columns);
  while (columns > 1 && measured.legendWidth > width * maxWidthShare) measured = draw(--columns);
  return measured.legendHeight;
}

/** Stacks the legend, subtitle and title above each Axes that has a legend to place or a subtitle. */
function stackHeaders(
  figure: Figure,
  { twinHosts, titles, subtitles, legends }: MplLayoutRequests,
  rcValues: ReadonlyMap<string, unknown>,
  drawSubtitles: boolean,
): void {
  // rc sizes can be names such as "large".
  const readStyle: HeaderStyle = (key) => Number(rcValues.get(key)) || Number(rcValues.get("font.size")) || 9;

  for (const members of Map.groupBy(figure.axes, (axes) => twinHosts.get(axes) ?? axes).values()) {
    const withLegend = members.filter((axes) => legends.has(axes));
    const subtitled = members.findLast((axes) => subtitles.has(axes));
    if (withLegend.length === 0 && subtitled === undefined) continue;

    // The legend of a twin goes to the right of its host's.
    const legendHeights = withLegend.map((axes, index) =>
      placeLegendAbove(figure, axes, legends.get(axes) ?? {}, {
        side: index === 0 ? "left" : "right",
        maxWidthShare: 1 / withLegend.length,
        readStyle,
      })
    );
    const legendTop = legendGap + Math.max(0, ...legendHeights);
    let baseline = Math.max(readStyle("axes.titlepad"), withLegend.length > 0 ? legendTop + titleGapOverLegend : 0);

    const titled = members.findLast((axes) => titles.has(axes));
    const title = titled && titles.get(titled);
    if (subtitled !== undefined) {
      const text = subtitles.get(subtitled) ?? "";
      const fontsize = readStyle("axes.titlesize") * 0.8;
      const ha = title?.kwargs["loc"] ?? rcValues.get("axes.titlelocation");
      if (drawSubtitles) {
        subtitled.annotate(text, [ha === "center" ? 0.5 : ha === "right" ? 1 : 0, 1], {
          xycoords: "axes fraction",
          xytext: [0, baseline],
          textcoords: "offset points",
          ha,
          va: "baseline",
          fontsize,
          color: rcValues.get("axes.labelcolor"),
        });
      }
      baseline += fontsize * (0.75 + 1.2 * (text.split("\n").length - 1)) + titleGapOverSubtitle;
    }
    // A title with its own y stays where the call put it.
    if (titled && title && title.kwargs["y"] === undefined) {
      const [text, ...rest] = title.args;
      titled.set_title(text, ...rest, { ...title.kwargs, pad: baseline });
    }
  }
}

/**
 * Lays out a figure whose calls have run, then does what depends on measurements.
 *
 * **Details**
 *
 * Hides value axes that bar labels replace, makes room for those labels, formats ticks, and stacks legends, subtitles
 * and titles above the plots.
 *
 * @param fitFigure - Runs tight_layout, or nothing when the calls set the margins themselves.
 */
export function layOutMplFigure(
  figure: Figure,
  requests: MplLayoutRequests,
  rcValues: ReadonlyMap<string, unknown>,
  fitFigure: () => void,
): void {
  hideLabelledAxes(figure, requests);
  fitFigure();
  // Each step changes the size of the Axes, which the next one measures.
  stackHeaders(figure, requests, rcValues, false);
  if (requests.legends.size > 0 || requests.subtitles.size > 0) fitFigure();
  makeRoomForBarLabels(figure, requests.labelledBars);
  if (requests.tickFormats.size > 0) {
    formatTicks(figure, requests);
    fitFigure();
  }
  stackHeaders(figure, requests, rcValues, true);
}
