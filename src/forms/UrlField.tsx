import React, { useEffect, useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2 } from '@grafana/data';
import { Field, InlineField, Input, useStyles2 } from '@grafana/ui';
import { isSafeUrl, sanitizeUrl } from 'utils';

/**
 * Why a typed address can't be used, or undefined when it can be or is empty.
 * The rule is the one the panel applies where it opens a link or draws an
 * icon (isSafeUrl): an http(s) address or a path.
 */
export const urlProblem = (raw: string | undefined, example: string): string | undefined =>
  raw !== undefined && raw.trim() !== '' && !isSafeUrl(raw)
    ? `Use an http(s) address or a path such as ${example}.`
    : undefined;

// How long typing must pause before an icon address is tried, so a half-typed
// address is not reported as broken.
export const IMAGE_CHECK_DELAY_MS = 600;

// Whether the image at `src` failed to load. False until it answers, and for
// an empty source.
const useImageFailed = (src: string): boolean => {
  const [answer, setAnswer] = useState<{ src: string; failed: boolean } | null>(null);
  useEffect(() => {
    if (src === '') {
      return;
    }
    let probe: HTMLImageElement | undefined;
    const timer = setTimeout(() => {
      probe = new Image();
      probe.onload = () => setAnswer({ src, failed: false });
      probe.onerror = () => setAnswer({ src, failed: true });
      probe.src = src;
    }, IMAGE_CHECK_DELAY_MS);
    return () => {
      clearTimeout(timer);
      if (probe) {
        probe.onload = null;
        probe.onerror = null;
      }
    };
  }, [src]);
  return answer?.src === src && answer.failed;
};

interface Props {
  id: string;
  label: string;
  // The address as saved: shown as typed, a bad one included.
  value: string | undefined;
  // Called with the text as typed.
  onChange: (raw: string) => void;
  // A path the error message suggests, e.g. "/d/abc".
  example: string;
  placeholder?: string;
  name?: string;
  tooltip?: string;
  className?: string;
  style?: React.CSSProperties;
  inputClassName?: string;
  // Try to load the address as an image and say so when it does not load.
  checkImage?: boolean;
  // The label above the field (Field) instead of beside it (InlineField).
  stacked?: boolean;
  // The field's accessible name, when it is not the label's text.
  ariaLabel?: string;
}

/**
 * A link or icon address field (#722). It keeps what is typed: an address the
 * panel won't use (javascript:, data:, //host, a half-typed scheme) stays in
 * the field, marked invalid, with a message under it, instead of being
 * cleared on the keystroke that made it unsafe. The panel sanitizes the saved
 * text wherever it opens a link or draws an icon (sanitizeUrl), so nothing
 * unsafe is ever followed or loaded.
 */
export const UrlField = ({
  id,
  label,
  value,
  onChange,
  example,
  placeholder,
  name,
  tooltip,
  className,
  style,
  inputClassName,
  checkImage = false,
  stacked = false,
  ariaLabel,
}: Props) => {
  const styles = useStyles2(getStyles);
  const raw = value ?? '';
  const problem = urlProblem(raw, example);
  const failed = useImageFailed(checkImage && !problem ? sanitizeUrl(raw) : '');
  const messageId = `${id}-message`;
  const loadId = `${id}-load`;
  const describedBy = [problem ? messageId : '', failed ? loadId : ''].filter(Boolean).join(' ');
  const input = (
    <Input
      id={id}
      value={raw}
      placeholder={placeholder}
      type="text"
      name={name}
      className={inputClassName}
      aria-label={ariaLabel}
      aria-invalid={problem ? true : undefined}
      aria-describedby={describedBy || undefined}
      onChange={(e) => onChange(e.currentTarget.value)}
    />
  );
  const error = problem ? <span id={messageId}>{problem}</span> : undefined;
  return (
    <>
      {stacked ? (
        <Field label={label} className={className} invalid={problem !== undefined} error={error}>
          {input}
        </Field>
      ) : (
        <InlineField
          grow
          label={label}
          tooltip={tooltip}
          className={className}
          style={style}
          invalid={problem !== undefined}
          // Grafana 11.0 types InlineField's error as a string, but renders
          // it as the children of FieldValidationMessage, as 12.0 does (typed
          // ReactNode there), so the span and the id the input points to
          // reach the page on both.
          error={error as unknown as string | undefined}
        >
          {input}
        </InlineField>
      )}
      {/* Always there when it checks, so a screen reader hears the warning
          when it appears. */}
      {checkImage && (
        <div id={loadId} role="status" className={failed ? styles.warning : undefined}>
          {failed ? 'This icon did not load. Check the address.' : null}
        </div>
      )}
    </>
  );
};

const getStyles = (theme: GrafanaTheme2) => ({
  warning: css({
    margin: theme.spacing(0, 0, 1, 0),
    color: theme.colors.warning.text,
    fontSize: theme.typography.bodySmall.fontSize,
  }),
});
