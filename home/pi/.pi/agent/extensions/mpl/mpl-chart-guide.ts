/** Guide to chart specs for mpl_render. Agents read it with codemode's describeNamespace("mpl"). */
export const mplChartGuide = `Reference for mpl_render. It draws with mpl, a TypeScript port of matplotlib 3.11. Write the calls you would write in matplotlib, ax.<method>(*args, **kwargs). This guide covers only what differs.

Call: const r = await tools.mpl_render({ calls: [["plot", [[1, 3, 2]], { label: "a" }], ["legend", []]], name: "example" }); image(r.image); return [r.pngPath, r.warnings];

Spec: { calls, theme?, rc?, grid?, scale?, svg?, name? }
- calls: [method, [positional args], {kwargs}], applied in order to the current Axes.
- grid: { rows, cols, sharex?, sharey?, width_ratios?, height_ratios? }. Axes are numbered row by row from 0. ["sca", [i]] makes Axes i current. ["twinx", []] adds a twin and makes it current.
- Figure calls take a "fig." prefix: fig.text, fig.suptitle, fig.supxlabel, fig.supylabel, fig.subplots_adjust, fig.autofmt_xdate, fig.tight_layout, fig.colorbar. fig.colorbar uses the last imshow or colour-mapped scatter on the current Axes.
- Values: null or NaN in a list is a gap in the data. {"$transform": "axes"} is ax.transAxes. {"$rc": key} is the theme's rcParams[key].
- theme: leave it out for macchiato, the user's dark theme. Pass "latte", the light one, only when the user says the chart will be printed or asks for a light background. A report, write-up or dashboard alone is not a reason.
- rc overrides rc keys, such as { "figure.figsize": [9, 4] }. It takes plain values, not {"$rc": key}. The default size is 7.2 x 4.2 inches.
- scale: PNG pixel multiplier from 0.25 to 4. The default 2 gives about 1440x840; use 3 for print.
- svg: true also writes an SVG. Files go to ~/.pi/agent/charts/. Copy one from there when the user wants it elsewhere.
- Margins: every image is cropped to what was drawn, plus exactly 0.5 inches on each side, whatever the layout. Don't set margins or crop the PNG yourself. The image size therefore differs a little from figure.figsize.
- tight_layout runs last unless the calls include fig.tight_layout or fig.subplots_adjust. It leaves room for fig.suptitle, so don't pass a rect for it. It ignores text, so make room with set_xlim or set_ylim for text near the edge. bar_label makes its own room. A warning says when something may be cut off.
- Subtitle: put dates, totals and units in ["$subtitle", ["Jan to Jun 2026, 18,300 total"]], not in the title. It goes under the title in smaller, muted text.
- Legend: ["legend", []] goes in a row between the title and the plot, in as many columns as fit. Pass loc only to put it elsewhere. For four or fewer lines with ends that are apart, write each name at the end of its line with text in the line's colour instead.
- To align the title with the tick labels instead of the Axes: ["set_title", [" "]] to keep its space, then ["fig.text", [0.5 / width, 1 - 0.5 / height, title], { ha: "left", va: "top", fontsize: 12, fontweight: "semibold" }] with the figsize in inches.

Result: { image, pngPath, svgPath?, warnings }. Look at the image before you finish. A bad call rejects the render, and the error says what to fix. codemode then drops what that script passed to store(), so store a spec in an earlier script than the one that renders it.

Colours: use the theme, not hex values, so that charts work in both themes. C0..C7 are blue, mauve, green, peach, red, teal, yellow, pink; use C4 for bad and C2 for good. Background {"$rc": "figure.facecolor"}, text {"$rc": "text.color"}, muted text {"$rc": "axes.labelcolor"}, gridlines {"$rc": "grid.color"}.
- Colour bars by category when the categories have an identity, such as vendors, models or teams, and keep each one's colour the same across charts. Use one colour for bars along a sequence, such as months or score ranges.
- Brand colours are fine when the user wants them. Swap any that are too close to the background, such as black on macchiato or white on latte.

Numbers:
- Bar values: ["bar_label", ["\${:,.0f}"]] labels the last bar or barh call, so call it after each one you want labelled. The argument is a format or a list with one string per bar. On stacked bars it shows the running total, so label the last series; { label_type: "center" } writes each bar's own length inside it. Other kwargs: padding, color, fontsize, fontweight. When every bar on the Axes is labelled, the value axis and gridlines disappear; call grid or $format_y to keep them.
- Ticks: ["$format_y", ["{:,.0f}"]] and $format_x format the numbers on an axis. Use one when ticks reach 1,000, or for money and percentages, but not for years.
- Formats are {} or {:[,][.decimals][f|%]} with text around it, such as "{:.1%}" or "{:,.0f} ms".
- Leave out cents and decimals that don't help the reader: $1,394 (76%), not $1,394.03 (76.2%).

Dates:
- {"$dates": ["2026-01-01", ...]} is a list of dates and {"$date": "..."} is one. Strings without an offset are UTC. Use them wherever matplotlib takes dates. barh takes them in left, with widths in days.
- Ticks: ["$date_x", []] for automatic dates, or ["$date_x", ["MonthLocator", { interval: 1 }, "%b %d"]] for a locator, its kwargs and a strftime format or "concise".
- toLocaleString in codemode ignores the locale, so format dates and thousands yourself.

Differences from matplotlib:
- Unsupported kwargs fail. Leave these out: zorder, bbox, alpha and rotation on text; rotation and zorder on fig.text; zorder and bbox on annotate; title, reverse, framealpha, labels, handles, handlelength and columnspacing on legend, which takes no positional arguments; x and y on fig.suptitle, fig.supxlabel and fig.supylabel; solid_capstyle on plot, which rc "lines.solid_capstyle" sets for the whole chart; yerr and hatch on bar; xerr and hatch on barh; labelcolor on tick_params; ha in pie_label's textprops.
- barh has vertical gridlines, and none across its bars. There are no minor ticks.
- legend lists only the current Axes. For one legend with twinx, plot an empty line on the twin for each series of the first Axes: ["plot", [[], []], { color: "C0", label: "latency" }].
- pie: write values on the wedges with ["pie_label", ["{frac:.0%}"], { distance: 0.6, textprops: { color: {"$rc": "figure.facecolor"}, fontweight: "bold" } }], not autopct, which is hard to read here. It labels the last pie on the current Axes. The first argument is a str.format template with {absval} and {frac}, or a list with one string per wedge.
- Text has Latin, Greek, arrows and math symbols, but no emoji, Chinese, Japanese or Korean. For those, use Python: uv run --with matplotlib.`;
