import React from 'react';
import { css } from '@emotion/css';
import { SelectableValue } from '@grafana/data';

// Series names usually differ at the end ("… tx" / "… rx"), so a name that
// does not fit in a select is cut in the middle, not at the end: the head
// shrinks with an ellipsis and the last characters stay. The full name is
// the hover title.
const TAIL = 12;

const styles = {
  name: css`
    display: flex;
    min-width: 0;
    max-width: 100%;
  `,
  head: css`
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  `,
  tail: css`
    flex-shrink: 0;
    white-space: pre;
  `,
};

/** Grafana Select's formatOptionLabel for query pickers. */
export const formatQueryOptionLabel = (option: SelectableValue<string>, meta: { context: string }): React.ReactNode => {
  const label = String(option.label ?? option.value ?? '');
  if (meta.context !== 'value' || label.length <= TAIL) {
    return label;
  }
  return (
    <span className={styles.name} title={label}>
      <span className={styles.head}>{label.slice(0, -TAIL)}</span>
      <span className={styles.tail}>{label.slice(-TAIL)}</span>
    </span>
  );
};
