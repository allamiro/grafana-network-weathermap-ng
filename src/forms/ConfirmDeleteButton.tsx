import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { IconName } from '@grafana/data';
import { Button, ButtonVariant, ComponentSize, ConfirmModal } from '@grafana/ui';

// The Button props this component passes on, listed one by one: Grafana's
// ButtonProps is a union in newer releases (an icon-only button takes no
// children), which an Omit<> of it does not keep.
interface Props {
  /** The dialog's title, e.g. "Clear all nodes". */
  title: string;
  /** What goes, with counts, e.g. "Clear 70 nodes and 17 links?". */
  body: React.ReactNode;
  /** The dialog's confirm button, in the trigger's verb. */
  confirmText?: string;
  onConfirm: () => void;
  /**
   * Where focus goes after the delete: the section's Add button, since this
   * button is then disabled or gone.
   */
  focusAfterDelete: React.RefObject<HTMLElement | null>;
  /** The button's label. */
  children: React.ReactNode;
  icon?: IconName;
  size?: ComponentSize;
  fill?: 'solid' | 'outline' | 'text';
  variant?: ButtonVariant;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

type FocusTarget = React.RefObject<HTMLElement | null>;

// Grafana's modal does not hand focus back when it closes, so a keyboard user
// would be left on the page body. Focus moves once React has removed the
// dialog, never on a timer: a timer can fire while the dialog is still open,
// when its focus trap pulls focus back in, and focus is lost with the dialog.
const moveFocus = (pending: React.MutableRefObject<FocusTarget | null>) => {
  const target = pending.current;
  pending.current = null;
  target?.current?.focus();
};

/**
 * A delete button that asks first. Deleting nodes, links or scale values has
 * no undo short of discarding every unsaved panel change, so the dialog says
 * exactly what will go before anything is deleted.
 */
export const ConfirmDeleteButton = ({
  title,
  body,
  confirmText = 'Delete',
  onConfirm,
  focusAfterDelete,
  children,
  icon,
  size,
  fill,
  variant = 'destructive',
  disabled,
  className,
  style,
}: Props) => {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  // Where focus goes once the dialog has closed.
  const focusOnClose = useRef<FocusTarget | null>(null);
  const close = (focusTo: FocusTarget) => {
    focusOnClose.current = focusTo;
    setOpen(false);
  };
  // This button stays: in the commit that removes the dialog.
  useLayoutEffect(() => {
    if (!open) {
      moveFocus(focusOnClose);
    }
  }, [open]);
  // This button goes with the dialog (its item was deleted): after the
  // commit that removed both, when the dialog's focus trap is gone.
  useEffect(() => () => moveFocus(focusOnClose), []);
  return (
    <>
      <Button
        ref={trigger}
        icon={icon}
        size={size}
        fill={fill}
        variant={variant}
        disabled={disabled}
        className={className}
        style={style}
        onClick={() => setOpen(true)}
      >
        {children}
      </Button>
      <ConfirmModal
        isOpen={open}
        title={title}
        body={body}
        description="To undo, use Discard panel changes (this also drops your other edits)."
        confirmText={confirmText}
        onConfirm={() => {
          close(focusAfterDelete);
          onConfirm();
        }}
        // Cancel, Escape or the close button: back to the button that opened it.
        onDismiss={() => close(trigger)}
      />
    </>
  );
};

/** "1 node", "70 nodes". */
export const countOf = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
