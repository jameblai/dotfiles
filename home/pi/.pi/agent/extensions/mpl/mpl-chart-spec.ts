import { Type } from "typebox";
import type { Static } from "typebox";

const AxisSharing = Type.Union([
  Type.Boolean(),
  Type.Literal("none"),
  Type.Literal("all"),
  Type.Literal("row"),
  Type.Literal("col"),
]);

const MplAxesGrid = Type.Object({
  rows: Type.Integer({ minimum: 1 }),
  cols: Type.Integer({ minimum: 1 }),
  sharex: Type.Optional(AxisSharing),
  sharey: Type.Optional(AxisSharing),
  width_ratios: Type.Optional(Type.Array(Type.Number())),
  height_ratios: Type.Optional(Type.Array(Type.Number())),
});

/** Schema for a chart as an agent describes it. Pi checks tool arguments against it. */
export const MplChartSpec = Type.Object({
  calls: Type.Array(Type.Array(Type.Unknown(), { minItems: 1 }), {
    description: '[method, [positional args], {kwargs}], e.g. ["bar", [names, values], { color: "C1" }]',
  }),
  theme: Type.Optional(Type.Union([Type.Literal("macchiato"), Type.Literal("latte")], {
    description: "macchiato (dark) unless the user asks for a light or printed chart, then latte",
  })),
  rc: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  grid: Type.Optional(MplAxesGrid),
  scale: Type.Optional(Type.Number({ minimum: 0.25, maximum: 4 })),
  svg: Type.Optional(Type.Boolean({ description: "also write the chart as SVG" })),
  name: Type.Optional(Type.String({ description: "start of the file name, such as latency-by-region" })),
});

/** Chart as an agent describes it: matplotlib calls plus output settings. The calls themselves are not checked yet. */
export type MplChartSpec = Static<typeof MplChartSpec>;
