// Reading a saved CSS colour as the browser draws it (#574). Kept apart from
// utils so modules utils imports (missingData) can use it too.

let context: CanvasRenderingContext2D | undefined;
function colorContext(): CanvasRenderingContext2D {
  if (!context) {
    context = document.createElement('canvas').getContext('2d')!;
  }
  return context;
}

/**
 * A saved colour as the browser reads it (#574), in a form both this plugin's
 * colour maths and Grafana's colour helpers accept: `#rrggbb` for an opaque
 * colour, `rgba(r, g, b, a)` for a translucent one. Named colours,
 * `transparent`, hsl() and 3, 4 or 8-digit hex all count. Undefined for
 * anything that is not a colour, including non-strings.
 *
 * Uses a canvas fillStyle round trip: the canvas ignores a value it can't
 * parse and keeps its last fillStyle, so the value is set over two different
 * colours, and a real colour reads back the same both times. A colour the
 * canvas keeps in a newer syntax (oklch(), color()) is undefined here; the
 * tooltip reads those off a pixel itself (resolveTooltipTextColor).
 */
export function normalizeColor(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.trim() === '') {
    return undefined;
  }
  // CSS colours are case-insensitive: read them in lower case.
  const css = value.trim().toLowerCase();
  const ctx = colorContext();
  const previous = ctx.fillStyle;
  try {
    const readOver = (start: string) => {
      ctx.fillStyle = start;
      ctx.fillStyle = css;
      return String(ctx.fillStyle);
    };
    const read = readOver('#010203');
    if (read !== readOver('#040506')) {
      return undefined;
    }
    // A colour in a newer syntax that the canvas keeps as written (oklch(),
    // color()) is left alone: neither this plugin nor Grafana's helpers read it.
    return /^(?:#[0-9a-f]{6}|rgba?\()/i.test(read) ? read : undefined;
  } finally {
    ctx.fillStyle = previous;
  }
}
