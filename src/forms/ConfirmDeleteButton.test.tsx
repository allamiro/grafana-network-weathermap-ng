// A delete that asks first hands keyboard focus on as its dialog closes: to
// the section's Add button after the delete, back to its own button on
// Cancel. Focus must be there the moment the dialog leaves the page, never on
// the page body: moved later, on a timer, it can fire while the dialog is
// still open, where the dialog's focus trap pulls it back in, and focus is
// lost with the dialog (seen as a flaky focus test under load).
import React, { useLayoutEffect, useRef, useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ConfirmDeleteButton } from './ConfirmDeleteButton';
import { cancelDelete, confirmButton, confirmDelete } from '../test/confirmDelete';

const Section = () => {
  const add = useRef<HTMLButtonElement>(null);
  const [count, setCount] = useState(3);
  return (
    <>
      <button ref={add}>Add thing</button>
      <ConfirmDeleteButton
        title="Clear things"
        body={`Clear ${count} things?`}
        confirmText="Clear all"
        disabled={count === 0}
        onConfirm={() => setCount(0)}
        focusAfterDelete={add}
      >
        Clear All
      </ConfirmDeleteButton>
    </>
  );
};

// A list whose items each have their own Delete, which goes with its item.
const List = () => {
  const add = useRef<HTMLButtonElement>(null);
  const [items, setItems] = useState(['core', 'edge']);
  return (
    <>
      {items.map((item) => (
        <ConfirmDeleteButton
          key={item}
          title="Delete item"
          body={`Delete ${item}?`}
          onConfirm={() => setItems((all) => all.filter((i) => i !== item))}
          focusAfterDelete={add}
        >
          {`Delete ${item}`}
        </ConfirmDeleteButton>
      ))}
      <button ref={add}>Add item</button>
    </>
  );
};

// The element that has focus when the dialog leaves the page. A
// MutationObserver reports right after the change, before any timer runs.
const focusWhenDialogCloses = () =>
  new Promise<Element | null>((resolve) => {
    const observer = new MutationObserver(() => {
      if (!document.querySelector('[role="dialog"]')) {
        observer.disconnect();
        resolve(document.activeElement);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });

test('after the delete, focus is on Add the moment the dialog goes, never on the page body', async () => {
  render(<Section />);
  fireEvent.click(screen.getByRole('button', { name: 'Clear All' }));
  const focused = focusWhenDialogCloses();
  await confirmDelete();
  expect(await focused).toBe(screen.getByRole('button', { name: 'Add thing' }));
  expect(screen.getByRole('button', { name: 'Clear All' })).toBeDisabled();
});

test('Cancel hands focus back to the button the moment the dialog goes', async () => {
  render(<Section />);
  fireEvent.click(screen.getByRole('button', { name: 'Clear All' }));
  const focused = focusWhenDialogCloses();
  cancelDelete();
  expect(await focused).toBe(screen.getByRole('button', { name: 'Clear All' }));
});

test('a Delete that goes with its item hands focus to Add, even when timers run before React closes the dialog', async () => {
  render(<List />);
  fireEvent.click(screen.getByRole('button', { name: 'Delete core' }));
  // A 0 ms timer runs at once, before React has removed the dialog, as when
  // React yields to the browser on a busy page. Longer ones (waitFor's) run
  // as usual. A plain function, not a jest mock, so waitFor keeps real timers.
  const realSetTimeout = window.setTimeout;
  window.setTimeout = ((callback: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) =>
    ms ? realSetTimeout(callback, ms, ...args) : (callback(...args), 0)) as typeof window.setTimeout;
  try {
    fireEvent.click(confirmButton());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  } finally {
    window.setTimeout = realSetTimeout;
  }
  expect(screen.queryByRole('button', { name: 'Delete core' })).toBeNull();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add item' })).toHaveFocus());
});

// Where focus is in the layout phase of every commit. A later sibling of the
// delete button, so its layout effects run after the button's own.
const focusSeen: Array<{ dialog: boolean; active: string }> = [];
const FocusProbe = () => {
  useLayoutEffect(() => {
    const el = document.activeElement;
    focusSeen.push({
      dialog: !!document.querySelector('[role="dialog"]'),
      active: el === document.body ? 'BODY' : (el?.textContent ?? ''),
    });
  });
  return null;
};

// The button moves focus in a layout effect, in the commit that removes the
// dialog, before the browser paints. A passive effect would run later, after
// a paint with focus on the page body, which a screen reader can announce.
test('in the very commit that removes the dialog, focus is already on Add', async () => {
  const ProbedSection = () => {
    const add = useRef<HTMLButtonElement>(null);
    const [count, setCount] = useState(3);
    return (
      <>
        <button ref={add}>Add thing</button>
        <ConfirmDeleteButton
          title="Clear things"
          body={`Clear ${count} things?`}
          confirmText="Clear all"
          disabled={count === 0}
          onConfirm={() => setCount(0)}
          focusAfterDelete={add}
        >
          Clear All
        </ConfirmDeleteButton>
        <FocusProbe />
      </>
    );
  };
  render(<ProbedSection />);
  fireEvent.click(screen.getByRole('button', { name: 'Clear All' }));
  focusSeen.length = 0;
  await confirmDelete();
  expect(focusSeen.find((seen) => !seen.dialog)).toEqual({ dialog: false, active: 'Add thing' });
});

// Where focus goes is kept only until it has moved. A Delete that moved focus
// to Add, then a dialog that goes unanswered with its button (the section is
// closed while it is open): focus must not jump to the old Add target.
test('after a Delete, reopened and unmounted unanswered: focus does not jump to the old Add target', async () => {
  const Host = () => {
    const add = useRef<HTMLButtonElement>(null);
    const [show, setShow] = useState(true);
    return (
      <div>
        <button ref={add}>Add Thing</button>
        <button onClick={() => setShow((s) => !s)}>Toggle</button>
        {show && (
          <ConfirmDeleteButton title="Delete thing" body="Delete it?" onConfirm={() => {}} focusAfterDelete={add}>
            Delete Thing
          </ConfirmDeleteButton>
        )}
      </div>
    );
  };
  // Lets any timer or animation frame that could move focus run.
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  render(<Host />);
  fireEvent.click(screen.getByRole('button', { name: 'Delete Thing' }));
  await confirmDelete();
  await settle();
  expect(screen.getByRole('button', { name: 'Add Thing' })).toHaveFocus();

  // From the keyboard: back to Delete Thing, which opens the dialog again.
  // (Opened from Add Thing, the dialog itself would hand focus back there.)
  screen.getByRole('button', { name: 'Delete Thing' }).focus();
  fireEvent.click(screen.getByRole('button', { name: 'Delete Thing' }));
  expect(within(screen.getByRole('dialog')).getByText('Delete it?')).toBeInTheDocument();
  // The section goes while the dialog is open (e.g. another link is selected).
  fireEvent.click(screen.getByRole('button', { name: 'Toggle' }));
  await settle();
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Add Thing' })).not.toHaveFocus();
});
