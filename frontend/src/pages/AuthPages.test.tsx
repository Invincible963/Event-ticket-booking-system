import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { LoginPage, RegisterPage } from './AuthPages';
import { api, ApiError } from '../api/client';
import { renderApp, userSession } from '../test/utils';

vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  api: { login: vi.fn(), register: vi.fn() },
  setAuthToken: vi.fn(),
}));
const login = vi.mocked(api.login);
const register = vi.mocked(api.register);

/**
 * In this Vitest version a vi.fn() that returns a rejected promise is reported as an unhandled
 * rejection even when the caller handles it, so failures use a plain function instead.
 */
const loginFailsWith = (err: Error) => {
  (api as { login: unknown }).login = async () => {
    throw err;
  };
};

const app = (
  <Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route path="/register" element={<RegisterPage />} />
    <Route path="/" element={<p>home page</p>} />
  </Routes>
);

describe('LoginPage', () => {
  beforeEach(() => {
    login.mockReset();
    (api as { login: unknown }).login = login;
  });

  it('signs in and goes to the dashboard', async () => {
    login.mockResolvedValue(userSession);
    renderApp(app, { route: '/login' });
    await userEvent.type(screen.getByLabelText(/email/i), 'uma@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'Passw0rd!x');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByText('home page')).toBeInTheDocument();
    expect(login).toHaveBeenCalledWith('uma@example.com', 'Passw0rd!x');
  });

  it('shows the server error for bad credentials', async () => {
    loginFailsWith(new ApiError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password.'));
    renderApp(app, { route: '/login' });
    await userEvent.type(screen.getByLabelText(/email/i), 'uma@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'wrong-password');
    await userEvent.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/incorrect email or password/i);
  });
});

describe('RegisterPage', () => {
  beforeEach(() => register.mockReset());

  it('validates the password length before calling the API', async () => {
    renderApp(app, { route: '/register' });
    await userEvent.type(screen.getByLabelText(/name/i), 'Uma');
    await userEvent.type(screen.getByLabelText(/email/i), 'uma@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'short');
    await userEvent.click(screen.getByRole('button', { name: /create account/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/at least 8/i);
    expect(register).not.toHaveBeenCalled();
  });

  it('creates the account and signs the user in', async () => {
    register.mockResolvedValue(userSession);
    renderApp(app, { route: '/register' });
    await userEvent.type(screen.getByLabelText(/name/i), 'Uma');
    await userEvent.type(screen.getByLabelText(/email/i), 'uma@example.com');
    await userEvent.type(screen.getByLabelText(/password/i), 'Passw0rd!x');
    await userEvent.click(screen.getByRole('button', { name: /create account/i }));
    await waitFor(() => expect(register).toHaveBeenCalledWith('Uma', 'uma@example.com', 'Passw0rd!x'));
    expect(await screen.findByText('home page')).toBeInTheDocument();
  });
});
