import { NavLink, Outlet } from 'react-router-dom';
import { useApp } from '../hooks/useApp';

const LINKS = [
  { to: '/admin', label: 'Dashboard', end: true },
  { to: '/admin/menu', label: 'Menu items' },
  { to: '/admin/orders', label: 'Orders' },
  { to: '/admin/reservations', label: 'Bookings' },
  { to: '/admin/feedback', label: 'Reviews' },
];

/**
 * Role gate + shared admin chrome. Only an authenticated admin can render the dashboard; every
 * nested admin page is rendered through <Outlet /> so they share one navigation bar.
 */
export default function AdminLayout() {
  const { user, authLoading } = useApp();

  // A stored token is still being verified by /auth/me; do not flash "not allowed" while that runs.
  if (authLoading) {
    return (
      <div className="container page">
        <div className="empty">Checking your session…</div>
      </div>
    );
  }

  /*
   * This gate is convenience, not security: the token's role decides what the UI shows, but the API
   * independently rejects every admin route with 403 when the token is not an admin. Editing this
   * component in devtools cannot read or change any data, because the server never trusts the client.
   */
  if (user?.role !== 'admin') {
    return (
      <div className="container page">
        <h1>Admin dashboard</h1>
        <div className="banner error">
          You must be signed in with the <strong>admin</strong> role to manage the restaurant.
        </div>
        <p className="muted">
          Sign in with the admin demo account (admin@srms.dev). The role comes from the token the
          server signed — the frontend cannot grant it, and the API rejects admin calls with 403
          without it.
        </p>
        <NavLink className="btn primary" to="/account">
          Go to sign in
        </NavLink>
      </div>
    );
  }

  return (
    <div className="container page">
      <div className="page-header">
        <div>
          <h1>Admin dashboard</h1>
          <p>Manage the menu, follow incoming orders and approve reservations.</p>
        </div>
        <span className="chip accent">signed in as {user.name} (admin)</span>
      </div>

      <nav className="tabs" aria-label="Admin navigation">
        {LINKS.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            end={link.end}
            className={({ isActive }) => `tab${isActive ? ' active' : ''}`}
          >
            {link.label}
          </NavLink>
        ))}
      </nav>

      <div style={{ marginTop: '1.25rem' }}>
        <Outlet />
      </div>
    </div>
  );
}
