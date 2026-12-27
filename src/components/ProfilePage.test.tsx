// The account page on a computer and a phone (docs/chino, settings 16.5.1,
// 16.5.2; 16.C12).

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ProfilePage } from './ProfilePage';

const signoutRedirect = vi.fn(async () => {});
vi.mock('react-oidc-context', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    user: { access_token: 'a.b.c', profile: { name: 'Robin Hale', email: 'robin@example.com' } },
    signoutRedirect,
  }),
}));

beforeEach(() => signoutRedirect.mockClear());
afterEach(cleanup);

test('16.C12: the heading account, sign out, then delete account as the amber-outline danger button', () => {
  render(<ProfilePage />);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('account');
  const out = screen.getByRole('button', { name: 'sign out' });
  const remove = screen.getByRole('button', { name: 'delete account' });
  expect(out.className).toContain('nc-btn--default');
  expect(remove.className).toContain('nc-btn--danger');
  expect(out.compareDocumentPosition(remove) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('16.C12: each button does what it did: sign out signs out, delete account asks first', async () => {
  render(<ProfilePage />);
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'delete account' })));
  expect(screen.getByRole('alertdialog')).toBeTruthy();
  expect(signoutRedirect).not.toHaveBeenCalled();
  cleanup();
  render(<ProfilePage />);
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'sign out' })));
  expect(signoutRedirect).toHaveBeenCalledTimes(1);
});
