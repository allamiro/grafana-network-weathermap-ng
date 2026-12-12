// Test setup, loaded right after jest-canvas-mock (jest.config.js). The mock
// parses colours with moo-color, which reads the alpha digit of a 4-digit hex
// colour (#rgba) as a two-digit value: #0008 came back with alpha 0.03
// instead of 0.533, and #000f was not opaque (#623). It reads 8-digit hex
// right, so each colour property is handed the 8-digit form of a 4-digit hex,
// which is what CSS defines #rgba to mean. Every other value goes to the mock
// unchanged.
const SHORT_HEX = /^\s*#([0-9a-f]{4})\s*$/i;

const expandShortHex = (value: unknown) => {
  const digits = typeof value === 'string' ? SHORT_HEX.exec(value)?.[1] : undefined;
  return digits === undefined ? value : `#${digits.replace(/./g, (digit) => digit + digit)}`;
};

for (const property of ['fillStyle', 'strokeStyle', 'shadowColor']) {
  const descriptor = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, property);
  const set = descriptor?.set;
  if (!descriptor || !set) {
    throw new Error(`jest-canvas-mock no longer defines a ${property} setter; revisit src/test/canvasMockColors.ts`);
  }
  Object.defineProperty(CanvasRenderingContext2D.prototype, property, {
    ...descriptor,
    set(this: CanvasRenderingContext2D, value: unknown) {
      set.call(this, expandShortHex(value));
    },
  });
}

export {};
