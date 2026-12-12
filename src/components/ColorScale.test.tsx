import { createTheme } from '@grafana/data';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { getData, theme } from 'testData';
import ColorScale from './ColorScale';

test('Creating a scale', () => {
  let testProps = {
    thresholds: [
      {
        color: '#5794F2',
        percent: 0,
      },
      {
        color: '#73BF69',
        percent: 10,
      },
      {
        color: '#FADE2A',
        percent: 20,
      },
      {
        color: '#FF9830',
        percent: 30,
      },
      {
        color: '#FA6400',
        percent: 40,
      },
      {
        color: '#E02F44',
        percent: 50,
      },
      {
        color: '#C4162A',
        percent: 60,
      },
      {
        color: '#B877D9',
        percent: 70,
      },
      {
        color: '#8F3BB8',
        percent: 80,
      },
      {
        color: '#ff00ce',
        percent: 90,
      },
    ],
    settings: getData(theme).settings,
  };

  // Render the panel
  const { rerender } = render(<ColorScale {...testProps} />);

  // Check if scale items are all rendered
  expect(screen.getAllByTestId('scale-item')).toHaveLength(testProps.thresholds.length);
  testProps.thresholds.forEach((t, i) => {
    if (i < testProps.thresholds.length - 1) {
      expect(screen.getByText(`${t.percent}% - ${testProps.thresholds[i + 1].percent}%`)).not.toBeNull();
    } else {
      expect(screen.getByText(`${t.percent}% - 100%`)).not.toBeNull();
    }
  });

  // Check that scale doesn't render without settings
  let testProps2 = { ...testProps };
  delete (testProps2.settings as Partial<typeof testProps2.settings>).scale;
  rerender(<ColorScale {...testProps2} />);

  expect(screen.queryByTestId('scale-item')).toBeNull();
});

// #278: explicit scale font color and optional background box.
test('scale font color override is applied to the title and labels', () => {
  const settings = structuredClone(getData(theme).settings);
  settings.scale.fontColor = 'rgb(255, 0, 204)';
  render(<ColorScale thresholds={[{ color: '#73BF69', percent: 0 }]} settings={settings} />);

  const title = screen.getByText(settings.scale.title);
  expect(getComputedStyle(title).color).toBe('rgb(255, 0, 204)');
  const label = screen.getByText('0% - 100%');
  expect(getComputedStyle(label).color).toBe('rgb(255, 0, 204)');
});

test('scale background box renders only when configured', () => {
  const settings = structuredClone(getData(theme).settings);
  const { rerender } = render(
    <ColorScale thresholds={[{ color: '#73BF69', percent: 0 }]} settings={settings} />
  );
  // Default: transparent, no border — exactly the old behavior. jsdom 20
  // reports an unset background as '', jsdom 26 as transparent black.
  const container = screen.getByTestId('color-scale');
  expect(getComputedStyle(container).background).toMatch(/^(|transparent|rgba\(0, 0, 0, 0\))$/);

  const boxed = structuredClone(settings);
  boxed.scale.backgroundColor = 'rgb(24, 27, 31)';
  rerender(<ColorScale thresholds={[{ color: '#73BF69', percent: 0 }]} settings={boxed} />);
  expect(getComputedStyle(screen.getByTestId('color-scale')).background).toContain('rgb(24, 27, 31)');
});

test('without an override the automatic contrast color is kept', () => {
  const settings = structuredClone(getData(theme).settings);
  render(<ColorScale thresholds={[{ color: '#73BF69', percent: 0 }]} settings={settings} />);
  // testData panel background is #FFFFFF -> auto contrast resolves dark.
  const title = screen.getByText(settings.scale.title);
  expect(getComputedStyle(title).color).not.toBe('');
});

// #327: Absolute Value legend labels can be formatted with a unit.
test('value mode without a scale unit renders raw numbers (pre-#327 behavior)', () => {
  const settings = structuredClone(getData(theme).settings);
  settings.colorScaleMode = 'value';
  delete settings.scale.scaleUnit;
  render(
    <ColorScale
      thresholds={[
        { color: '#73BF69', percent: 500000000 },
        { color: '#FF9830', percent: 750000000 },
      ]}
      settings={settings}
    />
  );
  expect(screen.getByText('500000000 – 750000000')).not.toBeNull();
  expect(screen.getByText('750000000+')).not.toBeNull();
});

test('value mode with a bps scale unit formats labels with automatic prefixes', () => {
  const settings = structuredClone(getData(theme).settings);
  settings.colorScaleMode = 'value';
  settings.scale.scaleUnit = 'bps';
  render(
    <ColorScale
      thresholds={[
        { color: '#73BF69', percent: 500000000 },
        { color: '#FF9830', percent: 750000000 },
      ]}
      settings={settings}
    />
  );
  // 500000000 bps -> "500 Mb/s", 750000000 bps -> "750 Mb/s".
  expect(screen.getByText('500 Mb/s – 750 Mb/s')).not.toBeNull();
  expect(screen.getByText('750 Mb/s+')).not.toBeNull();
});

// #44: the threshold labels had line-height 0px, so they collapsed onto the
// colour boxes and overlapped each other in a tall scale. nowrap keeps a
// "10% - 20%" range on one line next to its box.
test('threshold labels keep a readable line height on one line (#44)', () => {
  render(
    <ColorScale
      thresholds={[
        { color: '#73BF69', percent: 0 },
        { color: '#F2495C', percent: 50 },
      ]}
      settings={getData(theme).settings}
    />
  );
  const label = screen.getByText('0% - 50%');
  expect(getComputedStyle(label).lineHeight).toBe('normal');
  expect(getComputedStyle(label).whiteSpace).toBe('nowrap');
});

// #357: the scale's text colour and box border are theme tokens, so they
// follow light/dark switching. Hard-coded black text was unreadable on the
// dark theme.
test('the scale box uses theme tokens for text and border (#357)', () => {
  const gt = createTheme();
  const settings = structuredClone(getData(theme).settings);
  settings.scale.backgroundColor = 'rgb(24, 27, 31)';
  render(<ColorScale thresholds={[{ color: '#73BF69', percent: 0 }]} settings={settings} />);
  // toHaveStyle normalizes both sides, so a token written as hex or rgb compares equal.
  const box = screen.getByTestId('color-scale');
  expect(box).toHaveStyle({ color: gt.colors.text.primary });
  expect(box).toHaveStyle(`border: 1px solid ${gt.colors.border.weak}`);
});

// #461: optical level maps use signed thresholds (dBm). With signedValues on,
// the legend lists the bands low to high whatever order they were saved in,
// spells ranges as "a to b" (an en dash next to a minus sign, "-41 – -36",
// reads as a subtraction), and labels the open-ended top band "≥ a".
describe('signed value legend (#461)', () => {
  const opticalThresholds = [
    { color: '#9900ff', percent: 0 },
    { color: '#ff9900', percent: -41 },
    { color: '#ff0000', percent: -100 },
    { color: '#00ff00', percent: -36 },
  ];
  const signedSettings = (unit?: string) => {
    const settings = structuredClone(getData(theme).settings);
    settings.colorScaleMode = 'value';
    settings.link.signedValues = true;
    settings.scale.scaleUnit = unit;
    return settings;
  };
  const items = () => screen.getAllByTestId('scale-item');

  test('bands are sorted low to high with signed dBm labels', () => {
    render(<ColorScale thresholds={opticalThresholds} settings={signedSettings('dBm')} />);
    expect(items().map((i) => i.textContent)).toEqual([
      '-100 dBm to -41 dBm',
      '-41 dBm to -36 dBm',
      '-36 dBm to 0 dBm',
      '≥ 0 dBm',
    ]);
  });

  test('each swatch keeps the color of its own band after sorting', () => {
    render(<ColorScale thresholds={opticalThresholds} settings={signedSettings('dBm')} />);
    const swatches = items().map((i) => i.firstElementChild!);
    expect(swatches[0]).toHaveStyle({ backgroundColor: '#ff0000' });
    expect(swatches[1]).toHaveStyle({ backgroundColor: '#ff9900' });
    expect(swatches[2]).toHaveStyle({ backgroundColor: '#00ff00' });
    expect(swatches[3]).toHaveStyle({ backgroundColor: '#9900ff' });
  });

  test('without a scale unit the signed bounds are bare numbers', () => {
    render(<ColorScale thresholds={opticalThresholds} settings={signedSettings()} />);
    expect(items().map((i) => i.textContent)).toEqual(['-100 to -41', '-41 to -36', '-36 to 0', '≥ 0']);
  });

  test('the saved thresholds array is not reordered in place', () => {
    const thresholds = structuredClone(opticalThresholds);
    render(<ColorScale thresholds={thresholds} settings={signedSettings('dBm')} />);
    expect(thresholds.map((t) => t.percent)).toEqual([0, -41, -100, -36]);
  });

  test('value mode without signedValues keeps the pre-#461 labels and order', () => {
    const settings = signedSettings('dBm');
    delete settings.link.signedValues;
    render(<ColorScale thresholds={opticalThresholds} settings={settings} />);
    expect(items().map((i) => i.textContent)).toEqual([
      '0 dBm – -41 dBm',
      '-41 dBm – -100 dBm',
      '-100 dBm – -36 dBm',
      '-36 dBm+',
    ]);
  });
});

// #466: legend bounds near 0 dBm read as plain numbers, never "-500 mdBm",
// with and without Signed Values. Legend bounds use Grafana's automatic
// decimals, which give values under 1 three places.
describe('dBm legend bounds are never SI-scaled (#466)', () => {
  const nearZero = [
    { color: '#ff0000', percent: -3 },
    { color: '#00ff00', percent: -0.5 },
  ];
  const valueSettings = (signed: boolean) => {
    const settings = structuredClone(getData(theme).settings);
    settings.colorScaleMode = 'value';
    settings.link.signedValues = signed;
    settings.scale.scaleUnit = 'dBm';
    return settings;
  };
  const items = () => screen.getAllByTestId('scale-item').map((i) => i.textContent);

  test('signed legend', () => {
    render(<ColorScale thresholds={nearZero} settings={valueSettings(true)} />);
    expect(items()).toEqual(['-3 dBm to -0.500 dBm', '≥ -0.500 dBm']);
  });

  test('value-mode legend without Signed Values', () => {
    render(<ColorScale thresholds={nearZero} settings={valueSettings(false)} />);
    expect(items()).toEqual(['-3 dBm – -0.500 dBm', '-0.500 dBm+']);
  });
});

// The color scale is a label laid over the map: a node or link under it is
// hovered and clicked as anywhere else on the map. It took the pointer, even
// through its transparent background, so the map under it could not be
// hovered (#710), as the corner timestamp could not before #657.
describe('the color scale never takes the pointer (#710)', () => {
  const thresholds = [
    { color: '#73BF69', percent: 0 },
    { color: '#FF9830', percent: 50 },
    { color: '#C4162A', percent: 90 },
  ];
  // The box, and everything in it: pointer-events is inherited, so a child
  // that sets its own value takes the pointer back.
  const expectPointerPassesThrough = () => {
    const scale = screen.getByTestId('color-scale');
    expect(getComputedStyle(scale).pointerEvents).toBe('none');
    const inside = Array.from(scale.querySelectorAll('*'));
    // Guard against passing vacuously: the title and every band are there.
    expect(inside.length).toBeGreaterThan(thresholds.length);
    inside.forEach((el) => expect(getComputedStyle(el).pointerEvents).toMatch(/^(none|)$/));
  };

  test('with its default transparent background', () => {
    render(<ColorScale thresholds={thresholds} settings={structuredClone(getData(theme).settings)} />);
    expectPointerPassesThrough();
  });

  test('with a background box', () => {
    const settings = structuredClone(getData(theme).settings);
    settings.scale.backgroundColor = 'rgb(24, 27, 31)';
    render(<ColorScale thresholds={thresholds} settings={settings} />);
    expectPointerPassesThrough();
  });

  test('moved to fit the panel (#620)', () => {
    render(
      <ColorScale
        thresholds={thresholds}
        settings={structuredClone(getData(theme).settings)}
        spot={{ left: 40, top: 20 }}
      />
    );
    expectPointerPassesThrough();
  });
});
