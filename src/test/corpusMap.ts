// A saved map from the upgrade corpus (#559), src/test/upgrade-corpus/maps,
// as Grafana hands its options to the panel and the editor. Grafana 12 drops
// every null property when it loads a dashboard (null entries in arrays
// stay); Grafana 11.0 passes the options as saved, nulls included.
import fs from 'fs';
import path from 'path';
import { Weathermap } from 'types';

export type LoadedBy = 'Grafana 11' | 'Grafana 12';

export const corpusMap = (id: string, loadedBy: LoadedBy = 'Grafana 11'): Weathermap => {
  const text = fs.readFileSync(path.join(__dirname, 'upgrade-corpus', 'maps', `${id}.json`), 'utf8');
  const dropNulls = function (this: unknown, _key: string, value: unknown) {
    return value === null && !Array.isArray(this) ? undefined : value;
  };
  return JSON.parse(text, loadedBy === 'Grafana 12' ? dropNulls : undefined).options.weathermap;
};
