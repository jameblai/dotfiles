import type { ToolDefinition } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { MplNotLoaded } from "./mpl-chart-errors.ts";
import { mplChartGuide } from "./mpl-chart-guide.ts";
import { MplChartSpec } from "./mpl-chart-spec.ts";
import type { MplChartRenderer } from "./render-mpl-chart.ts";
import { saveMplChart } from "./save-mpl-chart.ts";

const MplRenderOutput = Type.Object({
  image: Type.Object({ type: Type.Literal("image"), data: Type.String(), mimeType: Type.String() }),
  pngPath: Type.String(),
  svgPath: Type.Optional(Type.String()),
  warnings: Type.Array(Type.String()),
});

async function loadMplChartRenderer(): Promise<MplChartRenderer | MplNotLoaded> {
  const module = await import("./render-mpl-chart.ts").catch((cause: unknown) => new MplNotLoaded(cause));
  return module instanceof MplNotLoaded ? module : module.createMplChartRenderer();
}

// Without structuredContent, codemode rejects the script's call with this text.
const toFailedResult = (error: Error) => ({
  content: [{ type: "text" as const, text: error.message }],
  details: undefined,
  isError: true,
});

/**
 * Creates mpl_render, the codemode tool that draws a matplotlib chart and returns it as an image and files.
 *
 * **Details**
 *
 * mpl loads on the first chart: pi starts faster, and still starts when mpl is not installed.
 */
export function createMplRenderTool(chartsDirectory: string, now: () => Date) {
  let renderer: ReturnType<typeof loadMplChartRenderer> | undefined;

  return {
    name: "mpl_render",
    label: "mpl render",
    description: "Draw data as a matplotlib chart in Catppuccin, saved as PNG and optionally SVG. " +
      "Use it instead of Python's matplotlib. Before the first chart, run this codemode script to read the guide: " +
      'return await describeNamespace("mpl")',
    parameters: MplChartSpec,
    outputSchema: MplRenderOutput,
    exposure: "codemode",
    namespace: {
      name: "mpl",
      aliases: ["matplotlib"],
      description: "Draw matplotlib charts and save them as PNG or SVG. Use it instead of Python's matplotlib",
      instructions: mplChartGuide,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    async execute(_toolCallId, spec) {
      renderer ??= loadMplChartRenderer();
      const renderMplChart = await renderer;
      if (renderMplChart instanceof Error) return toFailedResult(renderMplChart);
      const chart = renderMplChart(spec);
      if (chart instanceof Error) return toFailedResult(chart);
      const paths = saveMplChart(chart, chartsDirectory, spec.name ?? "chart", now());
      if (paths instanceof Error) return toFailedResult(paths);

      const image = { type: "image" as const, data: Buffer.from(chart.png).toString("base64"), mimeType: "image/png" };
      const warnings = [...chart.warnings];
      return {
        content: [image, { type: "text" as const, text: [...Object.values(paths), ...warnings].join("\n") }],
        structuredContent: { image, ...paths, warnings },
        details: undefined,
      };
    },
  } satisfies ToolDefinition<typeof MplChartSpec, undefined>;
}
