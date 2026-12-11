import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { EditorSlider, sliderValueChars } from './EditorSlider';

// The number box is sized for the longest value the slider can show (#543).
describe('sliderValueChars', () => {
  test.each([
    // [min, max, step, value, characters, the longest value]
    [0, 10, 1, 5, 2, '10'],
    [2, 40, 1, 12, 2, '40'],
    [0, 200, 1, 10, 3, '200'],
    [0, 1000, 10, 220, 4, '1000'],
    [-50, 50, undefined, 0, 3, '-50'],
    [-30, 60, undefined, 0, 3, '-30'],
    // A fractional step: 9.5 is longer than either end.
    [1, 10, 0.5, 2, 3, '9.5'],
    [0.5, 10, 0.5, 2, 3, '0.5'],
    [-1, 1, 0.25, 0, 5, '-0.75'],
    // A saved map can hold a value outside the range; it is shown as it is.
    [0, 200, 1, 12345, 5, '12345'],
    [0, 40, 1, -7.25, 5, '-7.25'],
  ])('min %p, max %p, step %p, value %p: %p characters (%s)', (min, max, step, value, chars, _longest) => {
    expect(sliderValueChars({ min, max, step, value })).toBe(chars);
  });

  test('a value that is not a number does not widen the box', () => {
    expect(sliderValueChars({ min: 0, max: 40, step: 1, value: NaN })).toBe(2);
    expect(sliderValueChars({ min: 0, max: 40, step: 1, value: undefined })).toBe(2);
  });
});

describe('EditorSlider', () => {
  test("renders Grafana's slider and passes its changes through", () => {
    const onChange = jest.fn();
    render(
      <EditorSlider ariaLabelForHandle="Scale Height" min={0} max={1000} step={10} value={220} onChange={onChange} />
    );
    const input = screen.getByDisplayValue('220');
    expect(document.querySelector('.rc-slider')).not.toBeNull();
    expect(screen.getByRole('slider', { name: 'Scale Height' })).toHaveAttribute('aria-valuemax', '1000');

    fireEvent.change(input, { target: { value: '1000' } });
    expect(onChange).toHaveBeenLastCalledWith(1000);
  });
});
