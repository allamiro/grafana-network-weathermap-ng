import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Slider } from '@grafana/ui';

interface TimelineSliderProps {
  min: number;
  max: number;
  step: number;
  /** Where the handle is: the step the panel works out for this render. */
  value: number;
  ariaLabelForHandle: string;
  /** What the handle says to a screen reader: the time label's text. */
  valueText: string;
  onChange: (value: number) => void;
}

/**
 * Grafana's Slider, with its handle where the panel puts it on every Grafana
 * the panel runs on (#722).
 *
 * In Grafana the panel gets the Slider of the Grafana it runs in. Grafana
 * 11's reads `value` only when it mounts, into state of its own; after that
 * only its handle moves it. Grafana 12.4's follows a new `value`, in an
 * effect. So on Grafana 11 the handle stayed put when the position moved
 * without the handle: Live, a refresh of a relative range ("now-1h") while
 * scrubbed, or a new time range.
 *
 * After `value` changes, and after a drag ends, this looks at the handle in a
 * render of its own, which comes after the Slider's effects have run: a Slider
 * that follows `value` shows it by then. One that still shows another step is
 * drawn again, and the new one takes `value` as it mounts. If the handle had
 * the keyboard, the new one gets it. A Slider that follows is never drawn
 * again, nor is one whose handle the user moved there (a scrub step, by mouse
 * or keyboard), nor one in the middle of a drag; that one is looked at again
 * when the drag ends.
 */
export function TimelineSlider({ value, valueText, ...props }: TimelineSliderProps) {
  const box = useRef<HTMLDivElement>(null);
  // The Slider's key: a new one is drawn when it goes up.
  const [drawn, setDrawn] = useState(0);
  // Goes up when the handle is to be looked at.
  const [looks, setLooks] = useState(0);
  // The key of a Slider drawn again whose handle is to take the keyboard.
  const refocus = useRef(-1);
  const handleNow = () => box.current?.querySelector<HTMLElement>('[role="slider"]') ?? null;

  // A state update from an effect, on purpose: it is drawn together with the
  // one a following Slider makes in its own effect, so the look below sees
  // what that Slider shows once it has followed.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
  useEffect(() => setLooks((n) => n + 1), [value]);
  const onAfterChange = useCallback(() => setLooks((n) => n + 1), []);
  useLayoutEffect(() => {
    const handle = handleNow();
    if (
      !handle ||
      handle.getAttribute('aria-valuenow') === String(value) ||
      handle.classList.contains('rc-slider-handle-dragging')
    ) {
      return;
    }
    refocus.current = handle.ownerDocument.activeElement === handle ? drawn + 1 : -1;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- from what the handle shows in the page
    setDrawn(drawn + 1);
    // Only on a look, not when `value` changes: that render comes before the
    // Slider has had a chance to follow it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [looks]);

  // After every render: the handle says the time, not the 0 to 500 step
  // (Grafana's Slider has no prop for aria-valuetext), and a handle drawn
  // again takes the keyboard back.
  useLayoutEffect(() => {
    const handle = handleNow();
    if (handle && valueText && handle.getAttribute('aria-valuetext') !== valueText) {
      handle.setAttribute('aria-valuetext', valueText);
    }
    if (refocus.current === drawn) {
      refocus.current = -1;
      handle?.focus({ preventScroll: true });
    }
  });

  // display: contents keeps the box out of the layout: Grafana's Slider is
  // laid out in the track, as it was without it.
  return (
    <div ref={box} style={{ display: 'contents' }}>
      <Slider key={drawn} {...props} value={value} onAfterChange={onAfterChange} />
    </div>
  );
}
