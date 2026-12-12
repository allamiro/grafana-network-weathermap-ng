// What Grafana does with the options an editor or the panel hands it: it
// merges them into the previous options rather than swapping them in
// (VizPanel.onOptionsChange in @grafana/scenes, behind Grafana's dashboards;
// seen live on 12.4 and 13.4). Arrays are replaced whole, and a key set to
// undefined is cleared, but a key that is left out keeps its old value. So a
// change that clears an option must set it to undefined: deleting the key
// does nothing.
//
// Use it in a harness's onChange to see the options Grafana would keep.
import { cloneDeep, isArray, mergeWith } from 'lodash';

export const applyGrafanaOptionsChange = <T extends object>(previous: T, update: T): T =>
  mergeWith(
    cloneDeep(previous),
    update,
    (objValue: unknown, srcValue: unknown, key: string, obj: Record<string, unknown>) => {
      if (isArray(srcValue)) {
        return srcValue;
      }
      // A customizer that returns undefined leaves the merge to lodash, which
      // skips undefined sources, so the key is cleared here instead.
      if (objValue !== srcValue && typeof srcValue === 'undefined') {
        obj[key] = srcValue;
        return;
      }
      return;
    }
  );
