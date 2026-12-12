// Types for large-map.js, for the Jest scale budgets (#561).
import { Weathermap } from '../../src/types';

export interface LargeMapOptions {
  nodes?: number;
  links?: number;
  seed?: number;
  zones?: boolean;
  animation?: boolean;
  timeline?: boolean;
  statusQueries?: boolean;
  tooltipMetrics?: boolean;
  portLabels?: boolean;
  linkTypes?: boolean;
  linkNames?: boolean;
  minLabelSize?: number;
}

export function largeMap(opts?: LargeMapOptions): Weathermap;
export function largeMapDashboard(
  opts?: LargeMapOptions & {
    datasource?: string;
    range?: string;
    refresh?: string;
    wide?: boolean;
    uid?: string;
    title?: string;
    maxDataPoints?: number;
  }
): Record<string, unknown>;
export function prng(seed: number): () => number;
export function seriesName(kind: 'link' | 'node', index: number): string;
