import { encodePNGSync, renderRGBA, tracer } from "mpl";
import type { Canvas, Figure } from "mpl";

/** Space between the outermost drawn pixels and each side of the image. */
const chartMarginInches = 0.5;

/** Pixels that hold something other than background. Right and bottom are exclusive. */
interface InkBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function findInkBox({ w, h, u32 }: Canvas, background: number | undefined): InkBox | undefined {
  let [left, top, right, bottom] = [w, h, 0, 0];
  for (let y = 0; y < h; y++) {
    const row = u32.subarray(y * w, (y + 1) * w);
    const first = row.findIndex((pixel) => pixel !== background);
    if (first === -1) continue;
    left = Math.min(left, first);
    right = Math.max(right, row.findLastIndex((pixel) => pixel !== background) + 1);
    top = Math.min(top, y);
    bottom = y + 1;
  }
  return right === 0 ? undefined : { left, top, right, bottom };
}

/** Figure drawn with the same margin on all four sides. */
export interface CroppedMplFigure {
  readonly png: Uint8Array;
  /** Rewrites the figure's SVG text to show the same area as the PNG. */
  readonly cropSvg: (svg: string) => string;
  /** Whether something reaches the edge of the figure, so that part of it may be missing. */
  readonly touchesEdge: boolean;
}

/**
 * Draws a figure and gives it an equal margin on all sides, measured from the pixels drawn.
 *
 * **Details**
 *
 * tight_layout cannot do this: it ignores text and fig.text. The image is as large as its content plus the margins, so
 * its size differs a little from figure.figsize.
 */
export function cropMplFigure(figure: Figure, scale: number): CroppedMplFigure {
  const drawn = figure.toRGBA({ scale });
  const drawBlank = (width: number, height: number) =>
    renderRGBA({ width, height, dpi: drawn.dpi, background: figure.toScene().background, nodes: [] }, tracer);
  const ink = findInkBox(drawn, drawBlank(1, 1).u32[0]);
  if (ink === undefined) return { png: encodePNGSync(drawn), cropSvg: (svg) => svg, touchesEdge: false };

  const margin = Math.round(chartMarginInches * drawn.dpi);
  const width = ink.right - ink.left + 2 * margin;
  const height = ink.bottom - ink.top + 2 * margin;
  const cropped = drawBlank(width, height);
  for (let y = ink.top; y < ink.bottom; y++) {
    const row = drawn.u32.subarray(y * drawn.w + ink.left, y * drawn.w + ink.right);
    cropped.u32.set(row, (y - ink.top + margin) * width + margin);
  }
  // The encoder skips blocks of pixels marked as one flat colour, which the copied rows no longer are.
  cropped.mix.fill(1);

  const [x, y, svgWidth, svgHeight] = [ink.left - margin, ink.top - margin, width, height].map((pixels) => pixels / scale);
  return {
    png: encodePNGSync(cropped),
    cropSvg: (svg) =>
      svg
        .replace(/ width="[^"]*" height="[^"]*" viewBox="[^"]*"/u,
          ` width="${svgWidth}" height="${svgHeight}" viewBox="${x} ${y} ${svgWidth} ${svgHeight}"`)
        // The background is the first element.
        .replace(/(<svg[^>]*>\s*<rect) width="[^"]*" height="[^"]*"/u,
          `$1 x="${x}" y="${y}" width="${svgWidth}" height="${svgHeight}"`),
    touchesEdge: ink.left === 0 || ink.top === 0 || ink.right === drawn.w || ink.bottom === drawn.h,
  };
}
