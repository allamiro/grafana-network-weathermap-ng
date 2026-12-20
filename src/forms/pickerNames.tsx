import React from 'react';
import { css } from '@emotion/css';
import { useStyles2 } from '@grafana/ui';
import { Link, Node, Weathermap } from 'types';

// How the editor's node and link pickers name what they list (#722). On a
// map with VIA points and parallel links they listed a blank row for the VIA
// node, "EDGE-2 <> " and " <> SITE-NYC" for the pieces of a link through it,
// and two identical "CORE-A <> CORE-B" for a parallel pair.

const labelOf = (n: Node | undefined | null) => (typeof n?.label === 'string' ? n.label.trim() : '');

/**
 * A link end's name: its label, or "VIA" for an unlabelled VIA point, or "No
 * label"; "No node" for a saved link that lacks the end (#392).
 */
export const nodeEndName = (n: Node | undefined | null): string =>
  !n ? 'No node' : labelOf(n) || (n.isConnection ? 'VIA' : 'No label');

// Each entry's name, with " #1", " #2" after names that would otherwise be
// the same, in map order.
const numberRepeats = (entries: Array<[string, string]>): Map<string, string> => {
  const counts = new Map<string, number>();
  entries.forEach(([, name]) => counts.set(name, (counts.get(name) ?? 0) + 1));
  const seen = new Map<string, number>();
  return new Map(
    entries.map(([id, name]) => {
      if ((counts.get(name) ?? 0) < 2) {
        return [id, name];
      }
      const k = (seen.get(name) ?? 0) + 1;
      seen.set(name, k);
      return [id, `${name} #${k}`];
    })
  );
};

/**
 * The node picker's name for each node, by id. An unlabelled VIA point is
 * named by the nodes it joins, "VIA (EDGE-2 <> SITE-NYC)"; any other
 * unlabelled node is "No label". Names that would repeat are numbered.
 */
export function nodePickerNames(wm: Weathermap): Map<string, string> {
  const byId = new Map((wm.nodes ?? []).filter(Boolean).map((n) => [n.id, n]));
  const entries: Array<[string, string]> = (wm.nodes ?? []).filter(Boolean).map((n) => {
    let name = labelOf(n);
    if (!name && n.isConnection) {
      const joins = (wm.links ?? [])
        .filter((l) => l?.nodes?.some((m) => m?.id === n.id))
        .map((l) => l.nodes.find((m) => m && m.id !== n.id))
        .filter((m): m is Node => !!m)
        .map((m) => nodeEndName(byId.get(m.id) ?? m));
      name = joins.length > 0 ? `VIA (${joins.join(' <> ')})` : 'VIA';
    }
    return [n.id, name || 'No label'];
  });
  return numberRepeats(entries);
}

/** A link's picker name from its parts: "VPN 1 (FW <> TGW, Eth-Trunk1)". */
export const joinLinkName = ({ name, ends }: { name?: string; ends: string }, extra?: string): string => {
  const inner = [ends, extra].filter(Boolean).join(', ');
  if (name) {
    return inner ? `${name} (${inner})` : name;
  }
  return extra ? `${ends} (${extra})` : ends;
};

const portLabel = (link: Link, side: 'A' | 'Z') => {
  const label: unknown = link?.sides?.[side]?.portLabel;
  return typeof label === 'string' ? label.trim() : '';
};

// Words that tell a group of same-named links apart: their A port labels,
// else their Z port labels, else both, when those are all there and all
// different; otherwise #1, #2 in map order.
const tellApart = (group: Link[]): string[] => {
  const tries = [
    group.map((l) => portLabel(l, 'A')),
    group.map((l) => portLabel(l, 'Z')),
    group.map((l) => [portLabel(l, 'A'), portLabel(l, 'Z')].filter(Boolean).join(' <> ')),
  ];
  const works = tries.find((words) => words.every(Boolean) && new Set(words).size === words.length);
  return works ?? group.map((_, k) => `#${k + 1}`);
};

/**
 * The link picker's name for each link, by id. `parts` gives a link's own
 * name and its ends ("CORE-A <> CORE-B"). Links that would have the same
 * name get their port labels after it, or a number.
 */
export function linkPickerNames(
  links: Link[],
  parts: (link: Link) => { name?: string; ends: string }
): Map<string, string> {
  const listed = (links ?? []).filter(Boolean).map((link) => ({ link, parts: parts(link) }));
  const groups = new Map<string, typeof listed>();
  listed.forEach((e) => {
    const key = joinLinkName(e.parts);
    groups.set(key, [...(groups.get(key) ?? []), e]);
  });
  const names = new Map<string, string>();
  groups.forEach((group) => {
    const extras = group.length > 1 ? tellApart(group.map((e) => e.link)) : [];
    group.forEach((e, k) => names.set(e.link.id, joinLinkName(e.parts, extras[k])));
  });
  return names;
}

// Characters kept at the end of a long name, so two long names that start
// the same still differ where they are cut.
const TAIL = 12;

/**
 * A picker entry that is cut in the middle, not at the end, when it is too
 * long for the picker: "CORE-AGGREGATION-SW…ANKFURT-DC2-ROW14". The full
 * name is its title, shown on hover, and its text, read by screen readers.
 */
export const MiddleCut = ({ text }: { text: string }) => {
  const styles = useStyles2(getStyles);
  if (text.length <= TAIL * 2) {
    return <span>{text}</span>;
  }
  return (
    <span className={styles.cut} title={text}>
      <span className={styles.head}>{text.slice(0, -TAIL)}</span>
      <span className={styles.tail}>{text.slice(-TAIL)}</span>
    </span>
  );
};

const getStyles = () => ({
  // Exactly as wide as the picker: a zero width with a 100% minimum adds
  // nothing to the menu's own width, which grew to fit the longest name and
  // ran past the screen's edge, where the end of the name was lost.
  // white-space: pre keeps a space where the name is split.
  cut: css`
    display: inline-flex;
    width: 0;
    min-width: 100%;
    max-width: 100%;
    vertical-align: top;
    white-space: pre;
  `,
  head: css`
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  `,
  tail: css`
    flex: none;
  `,
});
