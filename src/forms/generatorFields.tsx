import React, { useEffect, useRef, useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Field, Input, useStyles2 } from '@grafana/ui';
import { GeneratorError, GeneratorIssue } from 'generators/shared';

// Fields shared by the generator forms (#267, #319). Numbers are kept as typed
// (a blank or half-typed "-" stays in the box) and read when Generate is
// pressed; a value that can't be used is reported under its field then,
// instead of being blocked or silently replaced while typing.

/** A typed number: NaN when blank or not a number. */
export const num = (raw: string): number => (raw.trim() === '' ? NaN : Number(raw));

/** A typed optional number: undefined when blank. */
export const optionalNum = (raw: string): number | undefined => (raw.trim() === '' ? undefined : Number(raw));

/**
 * Issues by field, and focus on the first field with one once it is shown
 * (after any dialog that was open has handed focus back).
 */
export function useFieldIssues(idPrefix: string) {
  const [issues, setIssues] = useState<GeneratorIssue[]>([]);
  const [attempt, setAttempt] = useState(0);
  const focusedFor = useRef(0);
  // The form the fields are in: focus is found through it, not the whole
  // document (src/plugin.test.ts).
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (attempt === 0 || focusedFor.current === attempt || issues.length === 0) {
      return;
    }
    focusedFor.current = attempt;
    root.current?.querySelector<HTMLElement>(`#${idPrefix}-${issues[0].field.replace(/\./g, '-')}`)?.focus();
  }, [attempt, issues, idPrefix]);
  return {
    root,
    issueFor: (field: string) => issues.find((i) => i.field === field)?.message,
    /** Runs `make`, showing its GeneratorError's issues (and nothing else) on failure. */
    attempt: <T,>(make: () => T): T | null => {
      try {
        const made = make();
        setIssues([]);
        return made;
      } catch (e) {
        if (e instanceof GeneratorError) {
          setIssues(e.issues);
          setAttempt((a) => a + 1);
          return null;
        }
        throw e;
      }
    },
    clear: () => setIssues([]),
  };
}

interface FieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  description?: string;
  placeholder?: string;
  type?: 'number' | 'text';
  disabled?: boolean;
  min?: number;
  className?: string;
}

/** A labelled input, its error underneath. */
export const GenField = ({
  id,
  label,
  value,
  onChange,
  error,
  description,
  placeholder,
  type = 'number',
  disabled,
  min,
  className,
}: FieldProps) => {
  const styles = useStyles2(getStyles);
  return (
    <Field
      label={label}
      description={description}
      invalid={!!error}
      error={error ? <span id={`${id}-error`}>{error}</span> : undefined}
      disabled={disabled}
      className={className ?? styles.field}
    >
      <Input
        id={id}
        type={type}
        value={value}
        min={min}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => onChange(e.currentTarget.value)}
      />
    </Field>
  );
};

export const getGeneratorStyles = (theme: GrafanaTheme2) => ({
  // Two short number fields side by side; on a narrow pane they still fit.
  pair: css`
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    column-gap: ${theme.spacing(1)};
  `,
  triple: css`
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    column-gap: ${theme.spacing(1)};
  `,
  heading: css`
    margin: ${theme.spacing(1, 0, 1)};
    font-size: ${theme.typography.bodySmall.fontSize};
    font-weight: ${theme.typography.fontWeightMedium};
    color: ${theme.colors.text.primary};
  `,
  presets: css`
    display: flex;
    flex-wrap: wrap;
    gap: ${theme.spacing(0.5)};
    margin-bottom: ${theme.spacing(1.5)};
  `,
  hint: css`
    margin: ${theme.spacing(-1, 0, 1.5)};
    color: ${theme.colors.text.secondary};
    font-size: ${theme.typography.bodySmall.fontSize};
  `,
  field: css`
    margin-bottom: ${theme.spacing(1.5)};
  `,
  collapse: css`
    width: 100%;
  `,
});

const getStyles = (theme: GrafanaTheme2) => ({
  field: css`
    margin-bottom: ${theme.spacing(1.5)};
  `,
});
