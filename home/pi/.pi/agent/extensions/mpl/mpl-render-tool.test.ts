import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { discoverAndLoadExtensions } from "@earendil-works/pi-coding-agent";
import { mplChartGuide } from "./mpl-chart-guide.ts";
import type { MplChartSpec } from "./mpl-chart-spec.ts";
import { createMplRenderTool } from "./mpl-render-tool.ts";

const directory = mkdtempSync(join(tmpdir(), "pi-mpl-"));
after(() => rmSync(directory, { recursive: true, force: true }));
const localTime = new Date(2026, 0, 2, 3, 4, 5, 6);
const tool = createMplRenderTool(directory, () => localTime);

async function drawChart(calls: MplChartSpec["calls"], options: Omit<MplChartSpec, "calls"> = {}) {
  const result = await tool.execute("test", { ...options, calls });
  assert.ok("structuredContent" in result, JSON.stringify(result.content));
  return result.structuredContent;
}

async function drawSvg(calls: MplChartSpec["calls"], options: Omit<MplChartSpec, "calls"> = {}): Promise<string> {
  const { svgPath } = await drawChart(calls, { ...options, svg: true });
  assert.ok(svgPath);
  return readFileSync(svgPath, "utf8");
}

async function chartFailure(spec: MplChartSpec, failingTool = tool): Promise<string> {
  const result = await failingTool.execute("test", spec);
  assert.ok("isError" in result);
  assert.ok(!("structuredContent" in result));
  return result.content.map(({ text }) => text).join("\n");
}

test("pi loads the extension and offers the tool to codemode scripts", async () => {
  const extension = fileURLToPath(new URL(".", import.meta.url));
  const { extensions, errors } = await discoverAndLoadExtensions([extension], directory, directory);
  assert.deepEqual(errors, []);
  assert.equal(extensions[0]?.tools.get("mpl_render")?.definition.exposure, "codemode");
});

test("returns the chart as an image and a file named after it", async () => {
  const { image, pngPath, svgPath } = await drawChart([["plot", [[1, 2, 3]]]], { name: "Latency by region!" });
  assert.equal(pngPath, join(directory, "latency-by-region-20260102-030405006.png"));
  assert.equal(svgPath, undefined);
  const png = readFileSync(pngPath);
  assert.equal(image.data, png.toString("base64"));
});

/** Distances from the background to the first other pixel, as left, top, right, bottom. */
function measureMargins(pngPath: string): number[] {
  const png = readFileSync(pngPath);
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  const idat: Buffer[] = [];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
    if (png.toString("latin1", at + 4, at + 8) === "IDAT") idat.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  }
  const data = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const pixels = Buffer.alloc(stride * height);
  const paeth = (a: number, b: number, c: number) => {
    const [pa, pb, pc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)];
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  let [left, top, right, bottom] = [width, height, 0, 0];
  for (let y = 0; y < height; y++) {
    const filter = data[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const at = y * stride + i;
      const a = i < 4 ? 0 : pixels[at - 4] ?? 0;
      const b = y === 0 ? 0 : pixels[at - stride] ?? 0;
      const c = i < 4 || y === 0 ? 0 : pixels[at - stride - 4] ?? 0;
      const predicted = [0, a, b, (a + b) >> 1, paeth(a, b, c)][filter ?? 0] ?? 0;
      pixels[at] = ((data[y * (stride + 1) + 1 + i] ?? 0) + predicted) & 255;
      if (pixels[at] !== pixels[i % 4]) {
        const x = i >> 2;
        [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + 1), y + 1];
      }
    }
  }
  return [left, top, width - right, height - bottom];
}

test("every chart has exactly half an inch around what was drawn", async () => {
  const bars = [["barh", [["a", "long name"], [3, 7]]], ["text", [7.1, 1, "$7 (70%)"]], ["set_xlim", [0, 9]], ["set_title", ["Cost"]]];
  const cases: [MplChartSpec["calls"], Omit<MplChartSpec, "calls">][] = [
    [bars, {}],
    [bars, { theme: "latte", scale: 3 }],
    [[...bars, ["fig.suptitle", ["All"]], ["fig.supylabel", ["y"]]], { grid: { rows: 2, cols: 2 } }],
    [[...bars, ["fig.subplots_adjust", [], { left: 0.3, right: 0.8, bottom: 0.4 }]], {}],
    [[["pie", [[1, 2]]]], { scale: 1 }],
  ];
  for (const [calls, options] of cases) {
    const { pngPath, warnings } = await drawChart(calls, options);
    assert.deepEqual(warnings, []);
    assert.deepEqual(measureMargins(pngPath), Array(4).fill(50 * (options.scale ?? 2)));
  }
});

test("the SVG shows the same area as the PNG, background included", async () => {
  const { pngPath, svgPath = "" } = await drawChart([["plot", [[1, 2, 3]]]], { svg: true });
  const png = readFileSync(pngPath);
  const [width, height] = [png.readUInt32BE(16) / 2, png.readUInt32BE(20) / 2];
  const [, x, y] = /viewBox="(\S+) (\S+) /u.exec(readFileSync(svgPath, "utf8")) ?? [];
  const svg = readFileSync(svgPath, "utf8");
  assert.ok(svg.includes(`width="${width}" height="${height}" viewBox="${x} ${y} ${width} ${height}"`));
  assert.ok(svg.includes(`<rect x="${x}" y="${y}" width="${width}" height="${height}"`));
});

test("warns when something runs off the figure", async () => {
  const { warnings } = await drawChart([["barh", [["a"], [1]]], ["text", [1, 0, "a label far too long to fit beside its bar"]]]);
  assert.match(warnings.join(), /may be cut off/u);
});

test("draws in Catppuccin Macchiato", async () => {
  const svg = await drawSvg([["plot", [[1, 2, 3]]]]);
  for (const colour of ["#24273a", "#8aadf4", "#a5adcb"]) assert.ok(svg.includes(colour), colour);
});

test("draws in Catppuccin Latte when asked, with the same layout", async () => {
  const calls = [["plot", [[1, 2, 3]], { color: { $rc: "text.color" } }], ["plot", [[3, 2, 1]]]];
  const latte = await drawSvg(calls, { theme: "latte" });
  for (const colour of ["#eff1f5", "#4c4f69", "#1e66f5"]) assert.ok(latte.includes(colour), colour);
  const withoutColours = (svg: string) => svg.replace(/#[0-9a-f]{6}/gu, "");
  assert.equal(withoutColours(latte), withoutColours(await drawSvg(calls)));
});

test("rc overrides the theme, for $rc too", async () => {
  const calls = [["plot", [[1, 2]], { color: { $rc: "text.color" } }]];
  assert.ok((await drawSvg(calls)).includes("#cad3f5"));
  assert.ok((await drawSvg(calls, { rc: { "text.color": "#123456" } })).includes("#123456"));
});

test("dates without an offset are UTC", async () => {
  const drawFrom = (date: string) => drawSvg([["plot", [{ $dates: [date, "2026-01-03"] }, [1, 2]]], ["$date_x", []]]);
  assert.equal(await drawFrom("2026-01-01"), await drawFrom("2026-01-01T00:00Z"));
  assert.equal(await drawFrom("2026-01-01 02:00"), await drawFrom("2026-01-01T03:00+01:00"));
  assert.notEqual(await drawFrom("2026-01-01"), await drawFrom("2026-01-01T03:00"));
});

test("calls draw on the Axes that sca and twinx select", async () => {
  const svg = await drawSvg([
    ["bar", [["a", "b"], [1, 2]]],
    ["twinx", []],
    ["plot", [["a", "b"], [30, null]], { color: "C1" }],
    ["sca", [1]],
    ["imshow", [[[1, 2], [3, 4]]]],
    ["fig.colorbar", []],
    ["sca", [2]],
    ["pie", [[3, 1]], { labels: ["x", "y"] }],
    ["pie_label", ["{frac:.0%}"], { textprops: { color: { $rc: "figure.facecolor" } } }],
    ["text", [0, 0, "note"], { transform: { $transform: "axes" } }],
  ], { grid: { rows: 1, cols: 3, width_ratios: [2, 1, 1] }, rc: { "svg.fonttype": "none" } });
  for (const text of ["75%", "25%", "note"]) assert.ok(svg.includes(text), text);
});

test("annotate takes xy by name, and draws arrows in the text colour", async () => {
  const arrow = { xytext: [1, 2], arrowprops: { arrowstyle: "->" } };
  const byName = await drawSvg([["plot", [[1, 3]]], ["annotate", ["x"], { ...arrow, xy: [0, 1] }]]);
  const visibleArrow = { ...arrow.arrowprops, color: { $rc: "text.color" } };
  assert.equal(byName, await drawSvg([["plot", [[1, 3]]], ["annotate", ["x", [0, 1]], { ...arrow, arrowprops: visibleArrow }]]));
  const red = await drawSvg([["plot", [[1, 3]]], ["annotate", ["x", [0, 1]], { ...arrow, arrowprops: { ...arrow.arrowprops, color: "#ff0000" } }]]);
  assert.ok(red.includes("#ff0000"));
});

test("axis limits and bar starts take dates", async () => {
  const names = { rc: { "svg.fonttype": "none" } };
  const gantt = [["barh", [["a", "b"], [25, 80]], { left: { $dates: ["2026-10-05", "2026-11-02"] } }], ["$date_x", ["MonthLocator", {}, "%b"]]];
  assert.match(await drawSvg(gantt, names), />Dec</u);
  const barFrom = (left: unknown) => drawSvg([["barh", [["a"], [25]], { left }], ["set_axisbelow", [true]]]);
  assert.equal(await barFrom({ $date: "2026-10-05" }), await barFrom({ $dates: ["2026-10-05"] }));
  const limits = ["set_xlim", [{ $date: "2026-12-01" }, { $date: "2027-04-01" }]];
  assert.match(await drawSvg([...gantt, limits], names), />Mar</u);
  const pair = ["set_xlim", [{ $dates: ["2026-12-01", "2027-04-01"] }]];
  assert.equal(await drawSvg([...gantt, pair]), await drawSvg([...gantt, limits]));
});

test("a twin Axes draws no second grid", async () => {
  const calls = [["plot", [[1, 2]]], ["twinx", []], ["plot", [[5, 9]]]];
  assert.equal(await drawSvg(calls), await drawSvg([...calls, ["grid", [false]]]));
  assert.notEqual(await drawSvg(calls), await drawSvg([...calls, ["grid", [true]]]));
});

test("null in a list is a gap in the data", async () => {
  const withGap = await drawSvg([["plot", [[1, null, 3, 4]]]]);
  assert.equal(withGap, await drawSvg([["plot", [[1, Number.NaN, 3, 4]]]]));
  await drawSvg([["imshow", [[[1, null], [2, 3]]]]]);
});

test("returns matplotlib's warnings", async () => {
  const { warnings } = await drawChart([["set_title", ["\u65e5"]]]);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0] ?? "", /Glyph 26085 .* missing/u);
});

test("a rejected chart says what failed and how to fix it", async () => {
  const cases: ReadonlyArray<readonly [MplChartSpec, RegExp]> = [
    [{ calls: [["grid", []], ["plot", [[1]], { colour: "red" }]] }, /^Chart call failed at calls\[1\], "plot": .*colour.* Fix that call/u],
    [{ calls: [["bar", ["a", "b"], [3, 7]]] }, /calls\[0\], "bar": expected \[method/u],
    [{ calls: [["fig.toSVG"]] }, /calls\[0\], "fig\.toSVG": it is not a supported matplotlib call/u],
    [{ calls: [["plot", [{ $ret: 0 }]]] }, /\{"\$ret":0\} is not \{"\$date"/u],
    [{ calls: [["pie", [[1, 3]]], ["sca", [1]], ["pie_label", ["{frac}"]]], grid: { rows: 1, cols: 2 } }, /current Axes, which has no pie/u],
    [{ calls: [["plot", [[1]], { color: { $rc: "nope" } }]] }, /"nope"\} is not .* a known rc key/u],
    [{ calls: [["plot", [{ $dates: ["soon"] }, [1]]]] }, /"soon" is not an ISO date/u],
    [{ calls: [["sca", [1]]] }, /the figure has Axes 0 to 0, not 1/u],
    [{ calls: [], rc: { nope: 1 } }, /^Chart figure could not be created: .*nope.* Fix rc or grid/u],
  ];
  for (const [spec, message] of cases) assert.match(await chartFailure(spec), message);
});

test("a colorbar takes ticks on either side", async () => {
  const heatmap = ["imshow", [[[1, 20], [30, 40]]]];
  for (const orientation of ["vertical", "horizontal"]) {
    const options = { rc: { "svg.fonttype": "none" } };
    const svg = await drawSvg([heatmap, ["fig.colorbar", [], { orientation, ticks: [13, 37] }]], options);
    assert.match(svg, />13</u);
    assert.match(svg, />37</u);
  }
});

test("stackplot stacks its series as filled bands", async () => {
  const x = { $dates: ["2026-01-01", "2026-02-01", "2026-03-01"] };
  const bands = [
    ["fill_between", [x, [0, 0, 0], [1, 2, 3]], { lw: 1, edgecolor: "C0", facecolor: "C2", label: "a" }],
    ["fill_between", [x, [1, 2, 3], [5, 7, 9]], { lw: 1, edgecolor: "C0", facecolor: "C6", label: "b" }],
    ["legend", []],
  ];
  const options = { labels: ["a", "b"], colors: ["C2", "C6"], edgecolor: "C0", lw: 1 };
  const expected = await drawSvg(bands);
  assert.equal(await drawSvg([["stackplot", [x, [1, 2, 3], [4, 5, 6]], options], ["legend", []]]), expected);
  assert.equal(await drawSvg([["stackplot", [x, [[1, 2, 3], [4, 5, 6]]], options], ["legend", []]]), expected);
  assert.match(await chartFailure({ calls: [["stackplot", [[1, 2], [1, 2, 3]]]] }), /series 0 must be a list as long as x/u);
});

test("an image has no gridlines unless a later call adds them", async () => {
  const image = ["imshow", [[[1, 2], [3, 4]]]];
  assert.equal(await drawSvg([image]), await drawSvg([image, ["grid", [false]]]));
  assert.notEqual(await drawSvg([image]), await drawSvg([image, ["grid", [true]]]));
});

const readable = { rc: { "svg.fonttype": "none" } };

test("horizontal bars have vertical gridlines unless the spec chooses", async () => {
  const bars = ["barh", [["a", "b"], [3, 7]]];
  const vertical = await drawSvg([bars], { rc: { "axes.grid.axis": "x" } });
  assert.equal(await drawSvg([bars]), vertical);
  assert.notEqual(await drawSvg([bars], { rc: { "axes.grid.axis": "y" } }), vertical);
  assert.equal(await drawSvg([["grid", [false]], bars]), await drawSvg([bars, ["grid", [false]]]));
});

test("bar_label writes values that fit, in place of the value axis", async () => {
  for (const method of ["bar", "barh"]) {
    const bars = [method, [["a", "b", "c"], [1234.5, -2345, null]]];
    const { svgPath = "", warnings } = await drawChart([bars, ["bar_label", ["\${:,.0f}"]]], { ...readable, svg: true });
    const svg = readFileSync(svgPath, "utf8");
    assert.deepEqual(warnings, []);
    assert.match(svg, />\$1,23[45]</u);
    assert.match(svg, />\u2212\$2,345</u);
    assert.doesNotMatch(svg, />NaN<|>1000</u);
    assert.match(await drawSvg([bars, ["bar_label", []], ["grid", [true]]], readable), />1000</u);
  }
});

test("bar_label shows totals on stacked bars, which keep their axis", async () => {
  const stack = [["bar", [["a"], [300]]], ["bar", [["a"], [421]], { bottom: [300] }]];
  const svg = await drawSvg([...stack, ["bar_label", []]], readable);
  assert.match(svg, />721</u);
  assert.match(svg, />200</u);
  assert.match(await drawSvg([...stack, ["bar_label", [], { label_type: "center" }]], readable), />421</u);
  assert.match(await drawSvg([...stack, ["bar_label", [["total"]]]], readable), />total</u);
});

test("bar_label keeps limits that the calls set, and inverted axes", async () => {
  const calls = [["barh", [["a", "b"], [3, 7]]], ["bar_label", []]];
  const limits = ["set_xlim", [0, 20]];
  assert.notEqual(await drawSvg([...calls, limits]), await drawSvg(calls));
  assert.notEqual(await drawSvg([...calls, ["invert_xaxis", []]]), await drawSvg(calls));
});

test("$format_x and $format_y format ticks", async () => {
  const svg = await drawSvg([
    ["plot", [[0, 0.5, 1], [0, 2_000_000, 4_000_000]]],
    ["$format_x", ["{:.0%}"]],
    ["$format_y", ["\${:,.0f}"]],
  ], readable);
  for (const label of ["100%", "$4,000,000"]) assert.ok(svg.includes(`>${label}<`), label);
  assert.ok(!svg.includes("1e6"));
});

test("a legend goes in a row above the plot unless the call places it", async () => {
  const lines = [["plot", [[1, 3]], { label: "first" }], ["plot", [[2, 1]], { label: "second" }]];
  const heightOf = (svg: string, text: string) =>
    Number(new RegExp(`y="([\\d.]+)"[^>]*>${text}<`, "u").exec(svg)?.[1]);
  const calls = [...lines, ["legend", []], ["set_title", ["Title"]], ["$subtitle", ["Subtitle"]]];
  const svg = await drawSvg(calls, readable);
  assert.equal(heightOf(svg, "first"), heightOf(svg, "second"));
  assert.ok(heightOf(svg, "Title") < heightOf(svg, "Subtitle"));
  assert.ok(heightOf(svg, "Subtitle") < heightOf(svg, "first"));
  const { warnings } = await drawChart(calls);
  assert.deepEqual(warnings, []);
  const inside = await drawSvg([...lines, ["legend", [], { loc: "upper left" }]], readable);
  assert.ok(heightOf(inside, "first") < heightOf(inside, "second"));
});

test("number formats and bar labels that cannot work say why", async () => {
  const bars = ["bar", [["a", "b"], [1, 2]]];
  const cases: ReadonlyArray<readonly [MplChartSpec["calls"], RegExp]> = [
    [[["plot", [[1, 2]]], ["bar_label", []]], /last bars on the current Axes, which has none/u],
    [[bars, ["bar_label", [["one"]]]], /1 labels for 2 bars/u],
    [[bars, ["bar_label", ["%.1f"]]], /"%\.1f" is not a number format/u],
    [[bars, ["$format_x", ["{:,}"]]], /the x axis shows category values/u],
    [[bars, ["$subtitle", []]], /expected one string/u],
  ];
  for (const [calls, message] of cases) assert.match(await chartFailure({ calls }), message);
});

test("a chart that cannot be written says where", async () => {
  const file = join(directory, "not-a-directory");
  writeFileSync(file, "");
  const message = await chartFailure({ calls: [] }, createMplRenderTool(file, () => localTime));
  assert.ok(message.startsWith(`Chart files could not be written to ${file} (`), message);
});

test("the kwargs that the guide says to leave out are unsupported", async () => {
  const bars = ["bar", [["a"], [1]]];
  const cases: ReadonlyArray<readonly [string, readonly unknown[], Readonly<Record<string, unknown>>]> = [
    ["text", [0, 0, "x"], { zorder: 3, bbox: {}, alpha: 0.5, rotation: 90 }],
    ["fig.text", [0, 0, "x"], { zorder: 3, rotation: 90 }],
    ["fig.supxlabel", ["x"], { x: 0.5, y: 0.9 }],
    ["fig.supylabel", ["x"], { x: 0.5, y: 0.9 }],
    ["annotate", ["x", [0, 0]], { zorder: 3, bbox: {} }],
    ["legend", [], { title: "x", reverse: true, framealpha: 0.5, labels: ["x"], handles: [], handlelength: 1, columnspacing: 1 }],
    ["fig.suptitle", ["x"], { x: 0.5, y: 0.9 }],
    ["plot", [[1, 2]], { solid_capstyle: "butt" }],
    ["bar", [["a"], [1]], { yerr: [0.1], hatch: "/" }],
    ["barh", [["a"], [1]], { xerr: [0.1], hatch: "/" }],
    ["tick_params", [], { labelcolor: "C0" }],
  ];
  for (const [method, args, kwargs] of cases) {
    for (const [name, value] of Object.entries(kwargs)) {
      const message = await chartFailure({ calls: [bars, ["imshow", [[[1, 2]]]], [method, [...args], { [name]: value }]] });
      assert.ok(message.includes(`'${name}'`), `${method} ${name}: ${message}`);
    }
  }
  const pieLabel = ["pie_label", ["{frac:.0%}"], { textprops: { ha: "center" } }];
  assert.match(await chartFailure({ calls: [["pie", [[1, 2]]], pieLabel] }), /'ha'/u);
});

test("every figure call in the guide exists", async () => {
  const supported = await chartFailure({ calls: [["fig.nope"]] });
  for (const [call] of mplChartGuide.matchAll(/\bfig\.[a-z_]+/gu)) assert.ok(supported.includes(call), call);
});
