// Deleting nodes, links or scale values asks first through Grafana's
// ConfirmModal. Its confirm button submits a react-hook-form form, so the
// delete lands a tick after the click: wait for the dialog to close.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';

/** The open confirm dialog's confirm button ("Delete" or "Clear all"). */
export const confirmButton = () =>
  screen.getByRole('dialog').querySelector<HTMLButtonElement>('button[type="submit"]')!;

/** Presses the confirm button in the open dialog and waits until it has closed. */
export const confirmDelete = async () => {
  fireEvent.click(confirmButton());
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
};

/** Presses Cancel in the open confirm dialog. */
export const cancelDelete = () => {
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
};
