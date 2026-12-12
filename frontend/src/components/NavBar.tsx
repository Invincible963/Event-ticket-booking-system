import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Button } from './ui';

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `whitespace-nowrap rounded-lg px-2 py-2 text-sm sm:px-3 font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${isActive ? 'bg-ink text-white' : 'text-ink-soft hover:bg-ink/5'}`;

/** Top navigation: brand, role-aware links and the sign-in/out controls. */
export function NavBar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <header className="sticky top-0 z-30 border-b border-ink/10 bg-paper/90 backdrop-blur">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:rounded-lg focus:bg-white focus:px-3 focus:py-2">
        Skip to content
      </a>
      <nav aria-label="Main" className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4">
        <Link to="/" className="flex items-center gap-2 font-display text-2xl font-bold text-ink">
          <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden>
            <rect width="32" height="32" rx="8" fill="#17142b" />
            <path d="M6 11a2 2 0 0 0 0 4v2a2 2 0 0 0 0 4h20a2 2 0 0 1 0-4v-2a2 2 0 0 1 0-4z" fill="#e5472b" />
          </svg>
          <span className="hidden sm:inline">Stubly</span>
          <span className="sr-only sm:hidden">Stubly home</span>
        </Link>

        {user ? (
          <div className="flex items-center gap-1 sm:gap-2">
            <NavLink to="/" end className={linkClass}>
              Events
            </NavLink>
            <NavLink to="/bookings" className={linkClass}>
              My bookings
            </NavLink>
            {user.role === 'admin' && (
              <NavLink to="/admin" className={linkClass}>
                Admin
              </NavLink>
            )}
            <span className="ml-2 hidden text-sm text-ink-soft md:inline">Hi, {user.name.split(' ')[0]}</span>
            <Button
              variant="ghost"
              className="whitespace-nowrap px-2 sm:px-4"
              onClick={() => {
                logout();
                navigate('/login');
              }}
            >
              Sign out
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <NavLink to="/login" className={linkClass}>
              Sign in
            </NavLink>
            <NavLink to="/register" className={linkClass}>
              Register
            </NavLink>
          </div>
        )}
      </nav>
    </header>
  );
}
