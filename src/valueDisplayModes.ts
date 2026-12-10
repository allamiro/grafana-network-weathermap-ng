import { ValueMappingMode } from 'types';

// The Value Display Mode choices, shared by the panel option and the per-metric
// overrides in the link editor so the two always read the same.
export const VALUE_DISPLAY_MODES: Array<{ label: string; value: ValueMappingMode; description: string }> = [
  { label: 'Last', value: 'last', description: 'Use the most recent data point' },
  { label: 'Average', value: 'avg', description: 'Mean of all data points in the time range' },
  { label: 'Min', value: 'min', description: 'Smallest value in the time range' },
  { label: 'Max', value: 'max', description: 'Largest value in the time range' },
  { label: '95th Percentile', value: 'p95', description: '95th percentile over the time range' },
];

// Saved options are hand-editable: anything other than a known mode means
// "no override" (the panel's mode), never a silent fallback to Last.
export const isValueMappingMode = (value: unknown): value is ValueMappingMode =>
  VALUE_DISPLAY_MODES.some((m) => m.value === value);

export const valueDisplayModeLabel = (mode: ValueMappingMode | undefined): string =>
  (VALUE_DISPLAY_MODES.find((m) => m.value === mode) ?? VALUE_DISPLAY_MODES[0]).label;
