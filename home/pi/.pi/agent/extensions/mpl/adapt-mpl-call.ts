import type { Axes } from "mpl";
import { isJsonObject } from "./decode-mpl-value.ts";
import type { MplCall } from "./decode-mpl-value.ts";

const millisecondsPerDay = 86_400_000;

function adaptAnnotate({ method, args, kwargs: { xy, ...kwargs } }: MplCall, textColor: unknown): MplCall {
  const { arrowprops } = kwargs;
  // mpl's own defaults are a black edge and a blue fill. color, ec and fc still win over these.
  const visibleArrow = isJsonObject(arrowprops)
    ? { arrowprops: { edgecolor: textColor, facecolor: textColor, ...arrowprops } }
    : {};
  return { method, args: xy === undefined ? args : [...args, xy], kwargs: { ...kwargs, ...visibleArrow } };
}

function toEpochDays(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toEpochDays);
  return value instanceof Date ? value.getTime() / millisecondsPerDay : value;
}

// matplotlib puts dates on the axis when bars start at dates. mpl draws the bars but leaves plain numbers,
// and refuses a single date for all bars.
function adaptBarh(call: MplCall, axes: Axes): MplCall {
  const { left } = call.kwargs;
  const first: unknown = Array.isArray(left) ? left[0] : left;
  if (!(first instanceof Date)) return call;
  axes.xaxis.convert({ kind: "datetime", values: new Float64Array() });
  return { ...call, kwargs: { ...call.kwargs, left: toEpochDays(left) } };
}

/**
 * Adapts a decoded call that matplotlib accepts but mpl refuses or draws differently.
 *
 * **Details**
 *
 * Covers `annotate(text, xy=...)`, arrows in the text colour, dates as axis limits, and `barh` bars that start at dates.
 */
export function adaptMplCall(call: MplCall, axes: Axes, textColor: unknown): MplCall {
  switch (call.method) {
    case "annotate":
      return adaptAnnotate(call, textColor);
    case "set_xlim":
    case "set_ylim":
      return { ...call, args: call.args.map(toEpochDays) };
    case "barh":
      return adaptBarh(call, axes);
    default:
      return call;
  }
}
