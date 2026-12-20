import { colorManipulator, createTheme, GrafanaTheme2 } from '@grafana/data';

// The dark theme's colors, made once (#722): see legendCardTheme.
let darkCardTheme: GrafanaTheme2 | undefined;

/**
 * The theme the legend cards (the status and animation legends) are drawn in
 * (#722): Grafana's, unless the map's background is dark in the light theme,
 * where the card takes the dark theme's colors. A white card on a dark map,
 * as the light theme drew it on every demo map, stood out more than the map
 * did, and disagreed with the color scale, whose text follows the map's
 * background. A map whose background matches the theme keeps exactly the
 * card it had, and so does every map in the dark theme: a dark card is what
 * Grafana's default theme has always drawn, on any map.
 */
export const legendCardTheme = (theme: GrafanaTheme2, mapBackdrop: string): GrafanaTheme2 => {
  if (theme.isDark) {
    return theme;
  }
  try {
    if (colorManipulator.getLuminance(mapBackdrop) >= 0.5) {
      return theme;
    }
  } catch (e) {
    return theme;
  }
  return (darkCardTheme ??= createTheme({ colors: { mode: 'dark' } }));
};
