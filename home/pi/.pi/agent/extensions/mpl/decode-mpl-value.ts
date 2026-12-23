import type { Axes } from "mpl";
import { MplCallInvalid } from "./mpl-chart-errors.ts";

/** One matplotlib call: `ax.<method>(*args, **kwargs)`, or `fig.<method>` for the figure. */
export interface MplCall {
  readonly method: string;
  readonly args: readonly unknown[];
  readonly kwargs: Readonly<Record<string, unknown>>;
}

/** Reports whether a value is a JSON object, not a list or null. */
export const isJsonObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

// A stand-in is an object for a value that JSON lacks, such as {"$date": "2026-01-31"}.
const isStandIn = (value: Readonly<Record<string, unknown>>): boolean =>
  Object.keys(value).some((key) => key.startsWith("$"));

function parseChartDate(value: unknown): Date | undefined {
  if (typeof value !== "string") return undefined;
  const hasTime = /[T ]\d/u.test(value);
  const hasOffset = hasTime && /(?:z|[+-]\d\d:?\d\d)$/iu.test(value);
  const date = new Date(hasTime ? `${value.replace(" ", "T")}${hasOffset ? "" : "Z"}` : `${value}T00:00Z`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/**
 * Decodes the JSON arguments of a matplotlib call, replacing stand-ins such as {"$rc": key} at any depth.
 *
 * @param axes - Axes that the call draws on.
 * @returns The call with values for mpl, or `MplCallInvalid` naming every stand-in that is malformed or unknown.
 */
export function decodeMplCall(
  call: MplCall,
  axes: Axes,
  rcValues: ReadonlyMap<string, unknown>,
): MplCall | MplCallInvalid {
  const problems: string[] = [];

  const decodeDate = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(decodeDate);
    const date = parseChartDate(value);
    if (date === undefined) problems.push(`${JSON.stringify(value)} is not an ISO date such as "2026-01-31"`);
    return date;
  };

  const decodeStandIn = (value: Readonly<Record<string, unknown>>): unknown => {
    const { $date, $dates = $date, $rc, $transform } = value;
    if ($dates !== undefined) return decodeDate($dates);
    if (typeof $rc === "string" && rcValues.has($rc)) return rcValues.get($rc);
    if ($transform === "axes") return axes.transAxes;
    problems.push(`${JSON.stringify(value)} is not {"$date": ...}, {"$dates": [...]}, {"$transform": "axes"} or {"$rc": a known rc key}`);
    return undefined;
  };

  const decodeEntries = (value: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> =>
    Object.fromEntries(Object.entries(value).map(([key, item]) => [key, decode(item)]));

  const decode = (value: unknown): unknown => {
    // JSON turns NaN into null, so null in a list is a gap in the data.
    if (Array.isArray(value)) return value.map((item) => item === null ? Number.NaN : decode(item));
    if (!isJsonObject(value)) return value;
    return isStandIn(value) ? decodeStandIn(value) : decodeEntries(value);
  };

  const decoded = { method: call.method, args: call.args.map(decode), kwargs: decodeEntries(call.kwargs) };
  return problems.length > 0 ? new MplCallInvalid(problems.join("; ")) : decoded;
}
