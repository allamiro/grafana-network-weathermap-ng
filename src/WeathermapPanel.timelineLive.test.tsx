// The Timeline Slider's handle is where the panel puts it, on every Grafana
// the panel runs on (#722).
//
// The panel is built against one @grafana/ui, but in Grafana it gets the one
// Grafana ships. Grafana 11's Slider reads its `value` prop once, when it
// mounts, into state of its own (useState(value ?? min)); after that only the
// handle and the number box move it. Grafana 12.4 and 13.4 follow a new
// `value`, in an effect. So on Grafana 11 the handle stayed where it was
// whenever the position moved without it: after Live, the label said "Live
// (latest)" and the map showed live values, but the handle stayed where it
// had been scrubbed to; while scrubbed, a refresh of a "now-1h" range or a new
// time range left the handle on its old step, and the next arrow key stepped
// from there. A Slider that does not show the panel's position after it has
// had a chance to follow it is now drawn again, with the keyboard given back
// to its handle. A scrub step, by mouse or keyboard, keeps the Slider that is
// there, as does a refresh that leaves the position, and one in the middle of
// a drag; a Slider that follows `value` (12.4) is never drawn again.
//
// The cases run on Sliders modelled on Grafana 11.0.0's, the oldest Grafana
// the panel supports, and on 12.4.0's (below), and on the one in
// node_modules, the 11.6 the panel is built against, which reads `value` as
// 11.0.0's does. Each is mocked in this file only.
import React, { useCallback, useEffect, useState } from 'react';
import usePrevious from 'react-use/lib/usePrevious';
import { dateTime, FieldType, LoadingState, PanelProps, toDataFrame } from '@grafana/data';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { WeathermapPanel } from './WeathermapPanel';
import { SimpleOptions } from './types';
import { getData, theme } from './testData';
import { handleVersionedStateUpdates } from './utils';

// What the panel uses of a Slider's props.
interface SliderProps {
  min: number;
  max: number;
  step?: number;
  value?: number;
  ariaLabelForHandle?: string;
  onChange?: (value: number) => void;
  onAfterChange?: (value: number) => void;
}

// Grafana 11.0.0's Slider (packages/grafana-ui/src/components/Slider/Slider.tsx
// at v11.0.0), less its styles and the vertical layout: the `value` prop goes
// into state once, on mount, and the rc-slider and the number box are drawn
// from that state.
const { default: RcSlider } = jest.requireActual<{ default: React.ComponentType<Record<string, unknown>> }>(
  'rc-slider'
);
function Grafana11Slider({ min, max, step, value, ariaLabelForHandle, onChange, onAfterChange }: SliderProps) {
  const [sliderValue, setSliderValue] = useState(value ?? min);
  const onSliderChange = useCallback(
    (v: number | number[]) => {
      const next = typeof v === 'number' ? v : v[0];
      setSliderValue(next);
      onChange?.(next);
    },
    [onChange]
  );
  const onSliderInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const v = Number.isNaN(+e.target.value) ? 0 : +e.target.value;
      setSliderValue(v);
      onChange?.(v);
      onAfterChange?.(v);
    },
    [onChange, onAfterChange]
  );
  return (
    <div>
      <div>
        <RcSlider
          min={min}
          max={max}
          step={step}
          defaultValue={value}
          value={sliderValue}
          onChange={onSliderChange}
          onChangeComplete={(v: number | number[]) => onAfterChange?.(typeof v === 'number' ? v : v[0])}
          ariaLabelForHandle={ariaLabelForHandle}
        />
        <input type="text" value={sliderValue} onChange={onSliderInputChange} />
      </div>
    </div>
  );
}

// Grafana 12.4.0's Slider (packages/grafana-ui/src/components/Slider/Slider.tsx
// at v12.4.0), less its styles, the vertical layout and the number box's
// parsing: the number box's text is the state, the handle is drawn from it,
// and a new `value` prop goes into it in an effect. 12.4 draws the handle with
// @rc-component/slider; the rc-slider here draws it the same way.
function Grafana124Slider({ min, max, step = 1, value, ariaLabelForHandle, onChange, onAfterChange }: SliderProps) {
  const [inputValue, setInputValue] = useState(String(value ?? min));
  const parsed = Number(inputValue);
  const numericValue = Number.isNaN(parsed) ? min : Math.min(max, Math.max(min, parsed));
  const previousValue = usePrevious(value);
  const externalValueChanged = value !== previousValue && value !== numericValue;
  useEffect(() => {
    if (externalValueChanged && value !== undefined) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- as Grafana 12.4's Slider does
      setInputValue(String(value));
    }
  }, [externalValueChanged, value]);
  const onSliderChange = useCallback(
    (v: number | number[]) => {
      const next = typeof v === 'number' ? v : v[0];
      setInputValue(String(next));
      onChange?.(next);
    },
    [onChange]
  );
  return (
    <div>
      <div>
        <RcSlider
          min={min}
          max={max}
          step={step}
          value={numericValue}
          onChange={onSliderChange}
          onChangeComplete={(v: number | number[]) => onAfterChange?.(typeof v === 'number' ? v : v[0])}
          ariaLabelForHandle={ariaLabelForHandle}
        />
        <input type="text" value={inputValue} onChange={(e) => setInputValue(e.target.value)} />
      </div>
    </div>
  );
}

// Which Slider the panel gets, set before each render.
let mockSlider: React.ComponentType<SliderProps> = Grafana11Slider;
jest.mock('@grafana/ui', () => ({
  ...jest.requireActual('@grafana/ui'),
  Slider: (props: SliderProps) => {
    const Drawn = mockSlider;
    return <Drawn {...props} />;
  },
}));
const installedSlider = jest.requireActual<{ Slider: React.ComponentType<SliderProps> }>('@grafana/ui').Slider;

// A one-hour range that ends now, so the bar says "Live (latest)" and the
// button "Live". Each step of the 500 is 7.2 s.
const T = Date.UTC(2026, 2, 1, 12, 0, 0);
const HOUR = 60 * 60_000;
// The saved options, the same object on every refresh, as Grafana passes them.
const weathermap = handleVersionedStateUpdates(getData(theme), theme);
weathermap.settings.link.timeline = { enabled: true };
const propsAt = (to: number, reading = 1, hours = 1): PanelProps<SimpleOptions> => {
  const timeRange = { from: dateTime(to - hours * HOUR), to: dateTime(to), raw: { from: `now-${hours}h`, to: 'now' } };
  return {
    id: 1,
    data: {
      state: LoadingState.Done,
      series: [
        toDataFrame({
          fields: [
            { name: 'Time', type: FieldType.time, values: [to - HOUR, to] },
            { name: 'value', type: FieldType.number, values: [reading, reading + 1] },
          ],
        }),
      ],
      timeRange,
    },
    timeRange,
    timeZone: 'utc',
    options: { weathermap },
    width: 600,
    height: 400,
    onOptionsChange: jest.fn(),
  } as unknown as PanelProps<SimpleOptions>;
};

const handle = () => screen.getByRole('slider');
const timeLabel = () => screen.getByTestId('weathermap-timeline').querySelector('span')!.textContent;
const liveButton = () => screen.getByRole('button', { name: 'Live' }) as HTMLButtonElement;
const stepBack = (el: HTMLElement) => fireEvent.keyDown(el, { key: 'ArrowLeft', keyCode: 37 });

// The rail is 500 px wide, a pixel a step, for a drag; jsdom lays nothing out.
let railSpy: jest.SpyInstance | undefined;
const fakeRail = () => {
  const real = HTMLElement.prototype.getBoundingClientRect;
  railSpy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.classList.contains('rc-slider')) {
      return { x: 0, y: 0, left: 0, top: 0, width: 500, height: 14, right: 500, bottom: 14 } as DOMRect;
    }
    return real.call(this);
  });
};
afterEach(() => {
  railSpy?.mockRestore();
  railSpy = undefined;
});

describe.each([
  { slider: "Grafana 11.0.0's Slider", Slider: Grafana11Slider, follows: false },
  { slider: 'the Slider the panel is built against', Slider: installedSlider, follows: false },
  { slider: "Grafana 12.4.0's Slider", Slider: Grafana124Slider, follows: true },
])('the Timeline Slider, with $slider', ({ Slider, follows }) => {
  beforeEach(() => {
    mockSlider = Slider;
  });

  test('Live puts the handle back at the right end', () => {
    render(<WeathermapPanel {...propsAt(T)} />);
    expect(handle().getAttribute('aria-valuenow')).toBe('500');
    stepBack(handle());
    stepBack(handle());
    stepBack(handle());
    expect(handle().getAttribute('aria-valuenow')).toBe('497');
    expect(timeLabel()).toBe('2026-03-01 11:59:38');

    fireEvent.click(liveButton());
    expect(timeLabel()).toBe('Live (latest)');
    expect(liveButton().disabled).toBe(true);
    expect(handle().getAttribute('aria-valuenow')).toBe('500');
    expect(handle().style.left).toBe('100%');
    expect(handle().getAttribute('aria-valuetext')).toBe('Live (latest)');

    // The handle drawn for Live scrubs as the first one did.
    stepBack(handle());
    expect(handle().getAttribute('aria-valuenow')).toBe('499');
    expect(timeLabel()).toBe('2026-03-01 11:59:52');
    expect(liveButton().disabled).toBe(false);
  });

  test('Live puts it back again after a second scrub', () => {
    render(<WeathermapPanel {...propsAt(T)} />);
    stepBack(handle());
    fireEvent.click(liveButton());
    fireEvent.keyDown(handle(), { key: 'Home', keyCode: 36 });
    expect(handle().getAttribute('aria-valuenow')).toBe('0');
    fireEvent.click(liveButton());
    expect(handle().getAttribute('aria-valuenow')).toBe('500');
  });

  test('a refresh of a "now-1h" range while scrubbed moves the handle with the range, and the keyboard stays on it', () => {
    const { rerender } = render(<WeathermapPanel {...propsAt(T)} />);
    const scrubbing = handle();
    act(() => scrubbing.focus());
    stepBack(scrubbing);
    stepBack(scrubbing);
    expect(scrubbing.getAttribute('aria-valuenow')).toBe('498');
    // The time picked, 14.4 s before T, is 44.4 s from the end of a range
    // 30 s on (step 493.8), and 74.4 s from the end of one 60 s on (489.7).
    rerender(<WeathermapPanel {...propsAt(T + 30_000, 5)} />);
    expect(handle().getAttribute('aria-valuenow')).toBe('494');
    expect(document.activeElement).toBe(handle());
    rerender(<WeathermapPanel {...propsAt(T + 60_000, 9)} />);
    expect(handle().getAttribute('aria-valuenow')).toBe('490');
    expect(handle().style.left).toBe('98%');
    expect(document.activeElement).toBe(handle());
    // Still scrubbed: the label holds the time picked, not the latest.
    expect(timeLabel()).toBe('2026-03-01 11:59:45');
    expect(handle().getAttribute('aria-valuetext')).toBe('2026-03-01 11:59:45');
    // A Slider that follows its value is not drawn again.
    if (follows) {
      expect(handle()).toBe(scrubbing);
    }
    // The next key steps from where the handle is shown: 489 is 79.2 s
    // before the range's end, 11:59:40.8.
    stepBack(document.activeElement as HTMLElement);
    expect(handle().getAttribute('aria-valuenow')).toBe('489');
    expect(timeLabel()).toBe('2026-03-01 11:59:40');
  });

  test('a new time range while scrubbed moves the handle, and the keyboard stays on it', () => {
    const { rerender } = render(<WeathermapPanel {...propsAt(T)} />);
    const scrubbing = handle();
    act(() => scrubbing.focus());
    fireEvent.keyDown(scrubbing, { key: 'Home', keyCode: 36 });
    expect(timeLabel()).toBe('2026-03-01 11:00:00');
    // The last 2 hours: 11:00 is half way along.
    rerender(<WeathermapPanel {...propsAt(T, 1, 2)} />);
    expect(handle().getAttribute('aria-valuenow')).toBe('250');
    expect(handle().style.left).toBe('50%');
    expect(document.activeElement).toBe(handle());
    expect(timeLabel()).toBe('2026-03-01 11:00:00');
    if (follows) {
      expect(handle()).toBe(scrubbing);
    }
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'ArrowRight', keyCode: 39 });
    expect(handle().getAttribute('aria-valuenow')).toBe('251');
    expect(timeLabel()).toBe('2026-03-01 11:00:14');
  });

  test('a refresh that moves the handle leaves the keyboard where it is, when the handle does not have it', () => {
    const { rerender } = render(
      <>
        <input aria-label="elsewhere" />
        <WeathermapPanel {...propsAt(T)} />
      </>
    );
    stepBack(handle());
    stepBack(handle());
    const elsewhere = screen.getByRole('textbox', { name: 'elsewhere' });
    act(() => elsewhere.focus());
    rerender(
      <>
        <input aria-label="elsewhere" />
        <WeathermapPanel {...propsAt(T + 60_000, 9)} />
      </>
    );
    expect(handle().getAttribute('aria-valuenow')).toBe('490');
    expect(document.activeElement).toBe(elsewhere);
  });

  test('a refresh during a drag keeps the drag, and the handle catches up when it is let go', () => {
    fakeRail();
    const { rerender } = render(<WeathermapPanel {...propsAt(T)} />);
    const dragged = handle();
    fireEvent.mouseDown(dragged, { clientX: 500 });
    fireEvent.mouseMove(document, { clientX: 400 });
    expect(dragged.getAttribute('aria-valuenow')).toBe('400');
    expect(timeLabel()).toBe('2026-03-01 11:48:00');
    // 36 s on: the time picked is 5 steps nearer the start.
    rerender(<WeathermapPanel {...propsAt(T + 36_000, 5)} />);
    expect(handle()).toBe(dragged);
    expect(dragged.classList).toContain('rc-slider-handle-dragging');
    fireEvent.mouseUp(document, { clientX: 400 });
    expect(handle().getAttribute('aria-valuenow')).toBe('395');
    expect(timeLabel()).toBe('2026-03-01 11:48:00');
  });

  // The controls: what must keep the Slider that is drawn.
  test('a data refresh that leaves the position keeps the handle, and the keyboard on it', () => {
    const { rerender } = render(<WeathermapPanel {...propsAt(T)} />);
    const scrubbing = handle();
    act(() => scrubbing.focus());
    stepBack(scrubbing);
    stepBack(scrubbing);
    expect(scrubbing.getAttribute('aria-valuenow')).toBe('498');
    // New readings for the same range.
    rerender(<WeathermapPanel {...propsAt(T, 5)} />);
    rerender(<WeathermapPanel {...propsAt(T, 9)} />);
    expect(handle()).toBe(scrubbing);
    expect(scrubbing.isConnected).toBe(true);
    expect(document.activeElement).toBe(scrubbing);
    expect(scrubbing.getAttribute('aria-valuenow')).toBe('498');
    expect(timeLabel()).toBe('2026-03-01 11:59:45');
  });

  test('stepping with the arrow keys keeps the handle, and the keyboard on it', () => {
    render(<WeathermapPanel {...propsAt(T)} />);
    const scrubbing = handle();
    act(() => scrubbing.focus());
    // Each key goes to the element that has the keyboard, as in a browser.
    for (const now of ['499', '498', '497', '496']) {
      stepBack(document.activeElement as HTMLElement);
      expect(handle()).toBe(scrubbing);
      expect(document.activeElement).toBe(scrubbing);
      expect(scrubbing.getAttribute('aria-valuenow')).toBe(now);
      expect(liveButton().disabled).toBe(false);
    }
    fireEvent.keyDown(scrubbing, { key: 'ArrowRight', keyCode: 39 });
    expect(handle()).toBe(scrubbing);
    expect(document.activeElement).toBe(scrubbing);
    expect(scrubbing.getAttribute('aria-valuenow')).toBe('497');
  });

  test('dragging the handle keeps it, and so does a click on the rail', () => {
    fakeRail();
    render(<WeathermapPanel {...propsAt(T)} />);
    const dragged = handle();
    fireEvent.mouseDown(dragged, { clientX: 500 });
    for (const x of [450, 400, 350]) {
      fireEvent.mouseMove(document, { clientX: x });
      expect(handle()).toBe(dragged);
      expect(dragged.getAttribute('aria-valuenow')).toBe(String(x));
    }
    fireEvent.mouseUp(document, { clientX: 350 });
    expect(handle()).toBe(dragged);
    fireEvent.mouseDown(document.querySelector('.rc-slider')!, { clientX: 125 });
    fireEvent.mouseUp(document, { clientX: 125 });
    expect(handle()).toBe(dragged);
    expect(dragged.getAttribute('aria-valuenow')).toBe('125');
    expect(timeLabel()).toBe('2026-03-01 11:15:00');
  });
});
