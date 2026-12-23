import { MplCallInvalid } from "./mpl-chart-errors.ts";

/** Function that writes a number the way a format template asks. */
export type MplNumberFormatter = (value: number) => string;

// Groups: text before, comma, decimals, type, text after.
const templatePattern = /^([^{}]*)\{(?::(,)?(?:\.(\d{1,2}))?([f%])?)?\}([^{}]*)$/u;

/**
 * Parses a str.format template with one number, such as "${:,.0f}" or "{:.1%}".
 *
 * **Details**
 *
 * Takes `{}` and `{:[,][.decimals][f|%]}`. Negative numbers get a minus sign (U+2212, as on matplotlib's ticks) in front
 * of a currency symbol: −$5, where Python writes $-5.
 */
export function parseMplNumberFormat(template: unknown): MplNumberFormatter | MplCallInvalid {
  const match = typeof template === "string" ? templatePattern.exec(template) : null;
  if (match === null) {
    return new MplCallInvalid(`${JSON.stringify(template)} is not a number format such as "{:,.0f}", "\${:,.2f}", "{:.0%}" or "{} ms"`);
  }
  const [, prefix = "", comma, decimals, type, suffix = ""] = match;
  // Python writes six decimals when "f" or "%" comes without a precision.
  const digits = decimals === undefined ? (type === undefined ? undefined : 6) : Number(decimals);
  const format = new Intl.NumberFormat("en-US", {
    useGrouping: comma !== undefined,
    minimumFractionDigits: digits ?? 0,
    maximumFractionDigits: digits ?? 10,
  });
  return (value) => {
    const size = format.format(Math.abs(type === "%" ? value * 100 : value)) + (type === "%" ? "%" : "");
    const sign = value < 0 && /[1-9]/u.test(size) ? "\u2212" : "";
    return /^\p{Sc}/u.test(prefix) ? `${sign}${prefix}${size}${suffix}` : `${prefix}${sign}${size}${suffix}`;
  };
}
