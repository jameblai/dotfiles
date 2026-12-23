function describeCause(cause: unknown): string {
  return (cause instanceof Error ? cause.message : String(cause)).replace(/\.$/u, "");
}

/** Failure to load the mpl package, usually because its npm install has not run. */
export class MplNotLoaded extends Error {
  /** Stable tag for a chart library that could not be loaded. */
  readonly _tag = "MplNotLoaded" as const;
  /** Step that failed. */
  readonly operation = "load-mpl" as const;
  /** Classified reason. */
  readonly reason = "import-failed" as const;

  constructor(cause: unknown) {
    super(
      `The chart library mpl could not be loaded (${describeCause(cause)}). ` +
        "Ask the user to run dot init --only pi-mpl and restart pi.",
      { cause },
    );
  }
}

/** Mistake in a matplotlib call that shows before mpl draws it. */
export class MplCallInvalid extends Error {
  /** Stable tag for a call that mpl never saw. */
  readonly _tag = "MplCallInvalid" as const;
  /** Step that failed. */
  readonly operation = "read-call" as const;
  /** Classified reason. */
  readonly reason = "invalid-call" as const;
}

/** Failure of one matplotlib call in a chart spec. */
export class MplCallRejected extends Error {
  /** Stable tag for a rejected matplotlib call. */
  readonly _tag = "MplCallRejected" as const;
  /** Step that failed. */
  readonly operation = "replay-call" as const;
  /** Whether the call itself was wrong, or mpl refused it. */
  readonly reason: "invalid-call" | "mpl-refused";
  /** Position of the call in the spec, from 0. */
  readonly callIndex: number;

  constructor(callIndex: number, method: unknown, cause: unknown) {
    super(
      `Chart call failed at calls[${callIndex}], ${JSON.stringify(method)}: ${describeCause(cause)}. ` +
        "Fix that call and render the chart again.",
      { cause },
    );
    this.reason = cause instanceof MplCallInvalid ? cause.reason : "mpl-refused";
    this.callIndex = callIndex;
  }
}

/** Failure to create or draw a figure, outside any one call. */
export class MplFigureRejected extends Error {
  /** Stable tag for a figure that mpl refused. */
  readonly _tag = "MplFigureRejected" as const;
  /** Step that failed. */
  readonly operation: "create-figure" | "draw-figure";
  /** Classified reason. */
  readonly reason = "mpl-refused" as const;

  constructor(operation: MplFigureRejected["operation"], cause: unknown) {
    super(
      operation === "create-figure"
        ? `Chart figure could not be created: ${describeCause(cause)}. Fix rc or grid and render the chart again.`
        : `Chart figure could not be drawn: ${describeCause(cause)}. Change the calls or rc and render the chart again.`,
      { cause },
    );
    this.operation = operation;
  }
}

/** Failure to write a drawn chart to disk. */
export class MplChartNotSaved extends Error {
  /** Stable tag for a chart file that could not be written. */
  readonly _tag = "MplChartNotSaved" as const;
  /** Step that failed. */
  readonly operation = "save-chart" as const;
  /** Classified reason. */
  readonly reason = "write-failed" as const;
  /** Directory the chart belongs in. */
  readonly directory: string;

  constructor(directory: string, cause: unknown) {
    super(
      `Chart files could not be written to ${directory} (${describeCause(cause)}). ` +
        "Check that the directory is writable and the disk has space, then render the chart again.",
      { cause },
    );
    this.directory = directory;
  }
}
