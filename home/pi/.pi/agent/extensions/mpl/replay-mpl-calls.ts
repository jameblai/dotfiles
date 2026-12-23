// Adapted from tools/replay-core.ts in mpl (ISC), which its package does not export.
import {
  AutoDateLocator,
  ConciseDateFormatter,
  DateFormatter,
  DayLocator,
  HourLocator,
  MinuteLocator,
  MonthLocator,
  SecondLocator,
  subplots,
  YearLocator,
} from "mpl";
import type { Axes, DateLocatorHandle, Figure } from "mpl";
import { adaptMplCall } from "./adapt-mpl-call.ts";
import { decodeMplCall, isJsonObject } from "./decode-mpl-value.ts";
import type { MplCall } from "./decode-mpl-value.ts";
import { parseMplNumberFormat } from "./format-mpl-number.ts";
import { labelMplBars } from "./label-mpl-bars.ts";
import { createMplLayoutRequests } from "./lay-out-mpl-figure.ts";
import type { MplLayoutRequests } from "./lay-out-mpl-figure.ts";
import { MplCallInvalid, MplCallRejected, MplFigureRejected } from "./mpl-chart-errors.ts";
import type { MplChartSpec } from "./mpl-chart-spec.ts";

type MethodName<T> = { [K in keyof T]-?: T[K] extends (...args: never[]) => unknown ? K : never }[keyof T] & string;

// mpl's private helpers are ordinary methods at run time, so calls are checked against these lists.
const axesMethods: ReadonlySet<string> = new Set([
  "annotate", "axhline", "axhspan", "axis", "axline", "axvline", "axvspan", "bar", "barh", "boxplot", "errorbar",
  "fill_between", "fill_betweenx", "grid", "hist", "hlines", "imshow", "invert_xaxis", "invert_yaxis", "legend", "pie",
  "pie_label", "plot", "scatter", "set_anchor", "set_aspect", "set_axis_off", "set_axis_on", "set_box_aspect",
  "set_title", "set_xlabel", "set_xlim", "set_xscale", "set_xticklabels", "set_xticks", "set_ylabel", "set_ylim",
  "set_yscale", "set_yticklabels", "set_yticks", "step", "text", "tick_params", "vlines",
] satisfies ReadonlyArray<MethodName<Axes>>);

const figureMethods: ReadonlySet<string> = new Set([
  "autofmt_xdate", "colorbar", "subplots_adjust", "suptitle", "supxlabel", "supylabel", "text", "tight_layout",
] satisfies ReadonlyArray<MethodName<Figure>>);

const dateLocators: ReadonlyMap<string, new (options: unknown) => DateLocatorHandle> = new Map(Object.entries({
  AutoDateLocator, YearLocator, MonthLocator, DayLocator, HourLocator, MinuteLocator, SecondLocator,
}));

const unknownCallReason = "it is not a supported matplotlib call. " +
  `Axes calls: ${[...axesMethods].join(", ")}. ` +
  `Figure calls: ${[...figureMethods].map((name) => `fig.${name}`).join(", ")}. ` +
  "Special calls: stackplot, bar_label, sca, twinx, $subtitle, $date_x, $format_x, $format_y";

const callShapeReason =
  'expected [method, [positional args], {kwargs}], such as ["bar", [["a", "b"], [3, 7]], { "color": "C1" }]';

function parseMplCall([method, args = [], kwargs = {}, ...rest]: readonly unknown[]): MplCall | MplCallInvalid {
  return typeof method === "string" && Array.isArray(args) && isJsonObject(kwargs) && rest.length === 0
    ? { method, args, kwargs }
    : new MplCallInvalid(callShapeReason);
}

function createFigure({ grid, rc }: MplChartSpec, style: string) {
  const { rows, cols, sharex = false, sharey = false, ...ratios } = grid ?? { rows: 1, cols: 1 };
  const [figure, axesRows] = subplots(rows, cols, {
    sharex,
    sharey,
    gridspec_kw: ratios,
    style,
    rc: rc ?? {},
    squeeze: false,
  });
  const axes = axesRows.flat();
  const [firstAxes] = axes;
  if (firstAxes === undefined) throw new Error("the grid has no Axes");
  return { figure, axes, firstAxes };
}

function setDateTicks(
  axes: Axes,
  [name = "AutoDateLocator", options = {}, format = "concise"]: readonly unknown[],
): MplCallInvalid | undefined {
  const Locator = typeof name === "string" ? dateLocators.get(name) : undefined;
  if (Locator === undefined) {
    const names = [...dateLocators.keys()].join(", ");
    return new MplCallInvalid(`the date locator must be one of ${names}, not ${JSON.stringify(name)}`);
  }
  const locator = new Locator(options);
  axes.xaxis.set_major_locator(locator);
  axes.xaxis.set_major_formatter(format === "concise" ? new ConciseDateFormatter(locator) : new DateFormatter(String(format)));
  return undefined;
}

/** Draws matplotlib's stackplot(x, *series, labels, colors), which mpl lacks, as filled bands. */
function drawStackplot(axes: Axes, { args: [x, ...series], kwargs }: MplCall): MplCallInvalid | undefined {
  const { labels = [], colors = [], ...options } = kwargs;
  // The series come one by one, or as one list of lists.
  const [first] = series;
  const rows: readonly unknown[] = series.length === 1 && Array.isArray(first) && Array.isArray(first[0]) ? first : series;
  if (!Array.isArray(x) || rows.length === 0 || !Array.isArray(labels) || !Array.isArray(colors)) {
    return new MplCallInvalid("expected [x, series, series, ...] with labels and colors as lists");
  }
  let lower = x.map(() => 0);
  for (const [index, row] of rows.entries()) {
    if (!Array.isArray(row) || row.length !== x.length) {
      return new MplCallInvalid(`series ${index} must be a list as long as x, which has ${x.length} values`);
    }
    const upper = lower.map((value, position) => value + Number(row[position]));
    const face = colors.length > 0 ? { facecolor: colors[index % colors.length] } : {};
    axes.fill_between(x, lower, upper, { ...options, ...face, label: labels[index] ?? "" });
    lower = upper;
  }
  return undefined;
}

/** Figure whose calls have run, and what they left for its layout. */
export interface ReplayedMplFigure {
  readonly figure: Figure;
  readonly requests: MplLayoutRequests;
}

/**
 * Replays the matplotlib calls of a chart spec onto a new figure.
 *
 * @param style - Text of an .mplstyle file.
 * @param rcValues - Every rc value of the chart, for {"$rc": key}.
 * @returns The figure with its layout requests, `MplFigureRejected` when rc or grid is wrong, or `MplCallRejected` for the first bad call.
 */
export function replayMplCalls(
  spec: MplChartSpec,
  style: string,
  rcValues: ReadonlyMap<string, unknown>,
): ReplayedMplFigure | MplFigureRejected | MplCallRejected {
  let created: ReturnType<typeof createFigure>;
  try {
    created = createFigure(spec, style);
  } catch (cause) {
    return new MplFigureRejected("create-figure", cause);
  }
  const { figure, axes } = created;
  let current: Axes = created.firstAxes;
  const pies = new Map<Axes, unknown>();
  const requests = createMplLayoutRequests();
  const choosesGridAxis = rcValues.get("axes.grid") === true && spec.rc?.["axes.grid.axis"] === undefined;

  const replayCall = (rawCall: readonly unknown[]): MplCallInvalid | undefined => {
    const parsed = parseMplCall(rawCall);
    if (parsed instanceof MplCallInvalid) return parsed;
    const decoded = decodeMplCall(parsed, current, rcValues);
    if (decoded instanceof MplCallInvalid) return decoded;
    const call = adaptMplCall(decoded, current, rcValues.get("text.color"));
    const { method, args, kwargs } = call;

    switch (method) {
      case "sca": {
        const [index] = args;
        const selected = typeof index === "number" ? axes[index] : undefined;
        if (selected === undefined) {
          return new MplCallInvalid(`the figure has Axes 0 to ${axes.length - 1}, not ${JSON.stringify(index)}`);
        }
        current = selected;
        return undefined;
      }
      case "twinx": {
        const host = requests.twinHosts.get(current) ?? current;
        // The theme turns on the grid, and a second one rarely lines up with the first.
        current = current.twinx().grid(false);
        axes.push(current);
        requests.twinHosts.set(current, host);
        return undefined;
      }
      case "set_axisbelow":
        // mpl has no such method, and the theme already draws the grid below the data.
        return args[0] === true ? undefined : new MplCallInvalid("only true is supported");
      case "$date_x":
        return setDateTicks(current, args);
      case "$format_x":
      case "$format_y": {
        const name = method === "$format_x" ? "x" : "y";
        const axis = name === "x" ? current.xaxis : current.yaxis;
        const format = parseMplNumberFormat(args[0]);
        if (format instanceof MplCallInvalid) return format;
        if (axis.units.kind !== "numeric") return new MplCallInvalid(`the ${name} axis shows ${axis.units.kind} values, not numbers`);
        requests.tickFormats.set(axis, { axes: current, name, format });
        return undefined;
      }
      case "$subtitle": {
        const [text] = args;
        if (typeof text !== "string" || args.length > 1 || Object.keys(kwargs).length > 0) {
          return new MplCallInvalid("expected one string and no keyword arguments");
        }
        requests.subtitles.set(current, text);
        return undefined;
      }
      case "bar_label": {
        const labelled = labelMplBars(current, call, rcValues);
        if (labelled instanceof MplCallInvalid) return labelled;
        requests.labelledBars.push(labelled);
        return undefined;
      }
      case "stackplot":
        return drawStackplot(current, call);
      case "fig.colorbar": {
        const mappable = current.artists.findLast((artist) =>
          artist.kind === "image" || (artist.kind === "scatter" && artist.mappable.kind === "some")
        );
        if (mappable === undefined) {
          return new MplCallInvalid("the current Axes has no imshow or colour-mapped scatter for a colorbar");
        }
        const { ticks, ...options } = kwargs;
        const { ax, orientation } = figure.colorbar(mappable, options);
        if (ticks !== undefined && orientation === "vertical") ax.set_yticks(ticks);
        if (ticks !== undefined && orientation === "horizontal") ax.set_xticks(ticks);
        return undefined;
      }
    }

    // matplotlib draws the theme's gridlines across images.
    if (method === "imshow") current.grid(false);
    if (method === "grid") requests.griddedAxes.add(current);
    // The theme's gridlines mark values on y. Horizontal bars have theirs on x.
    if (method === "barh" && choosesGridAxis && !requests.griddedAxes.has(current) && !requests.twinHosts.has(current)) {
      current.grid(false, "major", "y").grid(true, "major", "x");
    }

    const onFigure = method.startsWith("fig.");
    const target = onFigure ? figure : current;
    const name = onFigure ? method.slice("fig.".length) : method;
    const member: unknown = (onFigure ? figureMethods : axesMethods).has(name) ? Reflect.get(target, name) : undefined;
    if (typeof member !== "function") return new MplCallInvalid(unknownCallReason);
    if (method === "pie_label" && !pies.has(current)) {
      return new MplCallInvalid("it labels the last pie on the current Axes, which has no pie");
    }
    const positional = method === "pie_label" ? [pies.get(current), ...args] : args;
    const result: unknown = Reflect.apply(member, target, Object.keys(kwargs).length > 0 ? [...positional, kwargs] : positional);
    if (method === "pie") pies.set(current, result);
    if (method === "set_title") requests.titles.set(current, { args, kwargs });
    if (method === "legend") {
      if (kwargs["loc"] === undefined && kwargs["bbox_to_anchor"] === undefined) requests.legends.set(current, kwargs);
      else requests.legends.delete(current);
    }
    return undefined;
  };

  for (const [callIndex, rawCall] of spec.calls.entries()) {
    try {
      const invalid = replayCall(rawCall);
      if (invalid !== undefined) return new MplCallRejected(callIndex, rawCall[0], invalid);
    } catch (cause) {
      return new MplCallRejected(callIndex, rawCall[0], cause);
    }
  }
  return { figure, requests };
}
