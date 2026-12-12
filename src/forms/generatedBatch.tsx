import React, { useRef, useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Button, useStyles2 } from '@grafana/ui';
import { Node, Weathermap, Zone } from 'types';
import { withoutItems } from 'generators/shared';
import { ConfirmDeleteButton, countOf } from './ConfirmDeleteButton';

// The block a generator (#267, #319) made last in this editor session, so it
// can be replaced or removed in one step. Kept in the form only: a generated
// node saves as a plain node with nothing marking it as generated, and once
// the editor closes the block is just nodes. Generate only ever adds;
// replacing or removing the block asks first, since it may have been edited
// or linked since.

/**
 * What a generator makes from the form's settings, or null when they need
 * fixing. `base` is the map the block goes onto: for Replace, the map without
 * the block being replaced, so a blank X and Y place the new block where the
 * old one was rather than under it (#722).
 */
export type Build = (base: Weathermap) => {
  nodes: Node[];
  zones?: Zone[];
  /** What was made, for the status line; by default the node count and first and last labels. */
  summary?: string;
} | null;

interface Props {
  value: Weathermap;
  onChange: (wm: Weathermap) => void;
  build: Build;
  /** What one block is called: "port grid", "rack". */
  noun: string;
  /** The Generate button's text, e.g. "Generate 24 ports". */
  generateLabel: string;
}

/**
 * Generate, then Replace and Remove for the block generated last. Every write
 * is one change of the map, so Discard (or Grafana's undo) takes it back in
 * one step.
 */
export const GeneratedBlockActions = ({ value, onChange, build, noun, generateLabel }: Props) => {
  const styles = useStyles2(getStyles);
  const [batch, setBatch] = useState<{ nodeIds: string[]; zoneIds: string[] } | null>(null);
  const [status, setStatus] = useState('');
  const generateButton = useRef<HTMLButtonElement>(null);

  // The block's nodes and zones still on the map (some may be deleted since).
  const liveIds = batch ? batch.nodeIds.filter((id) => value.nodes.some((n) => n.id === id)) : [];
  const liveZoneIds = batch ? batch.zoneIds.filter((id) => (value.zones ?? []).some((z) => z.id === id)) : [];
  const links = value.links.filter(
    (l) => liveIds.includes(l.nodes?.[0]?.id) || liveIds.includes(l.nodes?.[1]?.id)
  ).length;
  const takes =
    links > 0 ? `${countOf(liveIds.length, 'node')} and ${countOf(links, 'link')}` : countOf(liveIds.length, 'node');

  const describe = (nodes: Node[]) =>
    nodes.length > 1 && nodes[0].label && nodes[nodes.length - 1].label
      ? `${countOf(nodes.length, 'node')}, ${nodes[0].label} to ${nodes[nodes.length - 1].label}`
      : countOf(nodes.length, 'node');

  const generate = (replace: boolean) => {
    const next = replace && batch ? withoutItems(value, liveIds, liveZoneIds) : (structuredClone(value) as Weathermap);
    const made = build(next);
    if (!made) {
      return;
    }
    const zones = made.zones ?? [];
    next.nodes.push(...made.nodes);
    if (zones.length > 0) {
      next.zones = [...(next.zones ?? []), ...zones];
    }
    onChange(next);
    setBatch({ nodeIds: made.nodes.map((n) => n.id), zoneIds: zones.map((z) => z.id) });
    setStatus(`${replace ? `Replaced the last ${noun} with` : 'Added'} ${made.summary ?? describe(made.nodes)}.`);
  };

  const hasBlock = liveIds.length > 0 || liveZoneIds.length > 0;
  return (
    <>
      <Button
        ref={generateButton}
        variant="primary"
        icon="plus"
        onClick={() => generate(false)}
        className={styles.generate}
      >
        {generateLabel}
      </Button>
      {hasBlock && (
        <div className={styles.blockActions}>
          <ConfirmDeleteButton
            variant="secondary"
            size="sm"
            icon="sync"
            title={`Replace the last ${noun}`}
            body={`Replace the ${takes} generated last with a new ${noun} from these settings? Changes made to those nodes since are lost.`}
            confirmText="Replace"
            onConfirm={() => generate(true)}
            focusAfterDelete={generateButton}
          >
            Replace last {noun}
          </ConfirmDeleteButton>
          <ConfirmDeleteButton
            fill="outline"
            size="sm"
            icon="trash-alt"
            title={`Remove the last ${noun}`}
            body={`Remove the ${takes} generated last?`}
            confirmText="Remove"
            onConfirm={() => {
              onChange(withoutItems(value, liveIds, liveZoneIds));
              setStatus(`Removed ${countOf(liveIds.length, 'node')}.`);
              setBatch(null);
            }}
            focusAfterDelete={generateButton}
          >
            Remove last {noun}
          </ConfirmDeleteButton>
        </div>
      )}
      <div role="status" aria-live="polite" className={styles.status}>
        {status}
      </div>
    </>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  generate: css`
    width: 100%;
    justify-content: center;
    margin-top: ${theme.spacing(1)};
  `,
  blockActions: css`
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: ${theme.spacing(1)};
    margin-top: ${theme.spacing(1)};
  `,
  status: css`
    margin-top: ${theme.spacing(1)};
    color: ${theme.colors.text.secondary};
    font-size: ${theme.typography.bodySmall.fontSize};
    /* Kept in the page while empty, so screen readers announce what
       goes into it; it takes no room until then. */
    &:empty {
      margin: 0;
    }
  `,
});
