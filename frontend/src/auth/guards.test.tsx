import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { RequireAdmin, RequireAuth } from './guards';
import { adminSession, renderApp, userSession } from '../test/utils';

const routes = (
  <Routes>
    <Route path="/login" element={<p>login page</p>} />
    <Route path="/" element={<p>home page</p>} />
    <Route element={<RequireAuth />}>
      <Route path="/private" element={<p>private page</p>} />
    </Route>
    <Route element={<RequireAdmin />}>
      <Route path="/admin" element={<p>admin page</p>} />
    </Route>
  </Routes>
);

describe('route guards', () => {
  it('sends anonymous visitors to the login page', () => {
    renderApp(routes, { route: '/private' });
    expect(screen.getByText('login page')).toBeInTheDocument();
  });

  it('lets signed-in users through', () => {
    renderApp(routes, { route: '/private', session: userSession });
    expect(screen.getByText('private page')).toBeInTheDocument();
  });

  it('keeps regular users out of the admin area', () => {
    renderApp(routes, { route: '/admin', session: userSession });
    expect(screen.getByText('home page')).toBeInTheDocument();
  });

  it('lets admins into the admin area', () => {
    renderApp(routes, { route: '/admin', session: adminSession });
    expect(screen.getByText('admin page')).toBeInTheDocument();
  });
});
