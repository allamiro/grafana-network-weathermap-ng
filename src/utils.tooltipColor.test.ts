import { createTheme } from '@grafana/data';
import { resolveTooltipTextColor } from './utils';

test.each(['oklch(0.97 0 0)', 'color(display-p3 0 0 0 / 0)'])(
  'modern CSS background %s is composited to sRGB for Grafana contrast',
  (backgroundColor) => {
    const pixel = jest.fn().mockReturnValue({ data: new Uint8ClampedArray([244, 244, 244, 255]) });
    const ctx = { fillStyle: '', fillRect: jest.fn(), getImageData: pixel };
    // Browsers retain modern CSS syntax in fillStyle; Grafana 11 cannot parse it.
    const canvas = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never);
    try {
      const theme = createTheme({ colors: { mode: 'dark' } });
      const tooltip = { backgroundColor };
      expect(resolveTooltipTextColor(tooltip, theme)).toBe('#000000');
      expect(pixel).toHaveBeenCalledWith(0, 0, 1, 1);
      expect(ctx.fillRect).toHaveBeenCalledTimes(2);
      expect(tooltip).toEqual({ backgroundColor });
    } finally {
      canvas.mockRestore();
    }
  }
);
