import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../hooks/useApp';
import FormField from '../components/FormField';
import StatusBadge from '../components/StatusBadge';
import { DIETARY_TAGS } from '../data/menuData';
import { formatDate, formatMoney, isValidEmail } from '../utils/helpers';

export default function Account() {
  const {
    user,
    authLoading,
    signIn,
    signUp,
    signOut,
    updateProfile,
    notify,
    preferences,
    setDietaryPreferences,
    favouriteIds,
    menuItems,
    myOrders,
    myReservations,
  } = useApp();

  const [mode, setMode] = useState('signin');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  // Profile editing (PATCH /users/me).
  const [profile, setProfile] = useState({ name: '', phone: '' });
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileBusy, setProfileBusy] = useState(false);

  // Favourite ids come from the account (GET /users/me/favourites); the titles from the menu list.
  const favourites = useMemo(
    () => menuItems.filter((item) => favouriteIds.includes(item.id)),
    [menuItems, favouriteIds],
  );

  const handleChange = (id, value) => {
    setForm((prev) => ({ ...prev, [id]: value }));
    setErrors((prev) => (prev[id] ? { ...prev, [id]: undefined } : prev));
  };

  /**
   * Validation runs here for speed, but the server's answer is what counts: an ApiError carries the
   * same messages per field, so a rule can never drift between the two sides.
   */
  const handleSubmit = async (event) => {
    event.preventDefault();
    const next = {};
    if (mode === 'register' && form.name.trim().length < 2) next.name = 'Enter your name.';
    if (!isValidEmail(form.email)) next.email = 'Enter a valid email address.';
    if (mode === 'register' && form.password.length < 8) next.password = 'Use at least 8 characters, with a letter and a number.';
    if (mode === 'signin' && !form.password) next.password = 'Enter your password.';
    setErrors(next);
    setFormError('');
    if (Object.keys(next).length > 0) return;

    setBusy(true);
    try {
      const account =
        mode === 'register'
          ? await signUp({ name: form.name.trim(), email: form.email.trim(), password: form.password })
          : await signIn({ email: form.email.trim(), password: form.password });
      notify(`Signed in as ${account.name} (${account.role}).`);
    } catch (error) {
      // Server-side field messages land next to the inputs; anything else goes under the form.
      setErrors(error.fieldErrors ?? {});
      setFormError(error.message);
    } finally {
      setBusy(false);
    }
  };

  const saveProfile = async (event) => {
    event.preventDefault();
    setProfileBusy(true);
    try {
      const changes = {};
      if (profile.name.trim() && profile.name.trim() !== user.name) changes.name = profile.name.trim();
      if (profile.phone.trim() !== (user.phone ?? '')) changes.phone = profile.phone.trim() || null;
      if (Object.keys(changes).length === 0) {
        setProfileOpen(false);
        return;
      }
      const account = await updateProfile(changes);
      notify(`Profile updated for ${account.email}.`);
      setProfileOpen(false);
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setProfileBusy(false);
    }
  };

  const togglePreference = (tagId) => {
    const next = preferences.dietary.includes(tagId)
      ? preferences.dietary.filter((t) => t !== tagId)
      : [...preferences.dietary, tagId];
    setDietaryPreferences(next);
  };

  /* ------------------------------------------------ sign in (not authenticated) */
  if (!user) {
    // A stored token is being checked by /auth/me; showing the form for a moment would flash.
    if (authLoading) {
      return (
        <div className="container page">
          <div className="empty">Checking your session…</div>
        </div>
      );
    }

    return (
      <div className="container page">
        <div className="page-header">
          <div>
            <h1>{mode === 'register' ? 'Create your account' : 'Sign in'}</h1>
            <p>
              Accounts are real now: the password is hashed with bcrypt on the server, and a signed
              token comes back on success. The browser keeps the token, never the password.
            </p>
          </div>
        </div>

        <div className="split">
          <form className="card form" onSubmit={handleSubmit} noValidate>
            <div className="btn-row" role="tablist">
              <button
                type="button"
                className={`btn small ${mode === 'signin' ? 'primary' : 'ghost'}`}
                onClick={() => {
                  setMode('signin');
                  setErrors({});
                  setFormError('');
                }}
              >
                Sign in
              </button>
              <button
                type="button"
                className={`btn small ${mode === 'register' ? 'primary' : 'ghost'}`}
                onClick={() => {
                  setMode('register');
                  setErrors({});
                  setFormError('');
                }}
              >
                Create account
              </button>
            </div>

            {mode === 'register' && (
              <FormField id="name" label="Your name" value={form.name} onChange={handleChange} placeholder="Alex Lee" error={errors.name} required />
            )}
            <FormField id="email" label="Email" type="email" value={form.email} onChange={handleChange} error={errors.email} required placeholder="alex@example.com" />
            <FormField
              id="password"
              label="Password"
              type="password"
              value={form.password}
              onChange={handleChange}
              error={errors.password}
              required
              hint={mode === 'register' ? 'At least 8 characters, with a letter and a number.' : undefined}
            />

            {formError && <p className="error">{formError}</p>}

            <button className="btn primary" type="submit" disabled={busy}>
              {busy ? 'One moment…' : mode === 'register' ? 'Create account' : 'Sign in'}
            </button>
          </form>

          <aside className="card">
            <h3>What an account gives you</h3>
            <ul className="small muted">
              <li>Save favourite dishes and filter the menu by them.</li>
              <li>Store your dietary preferences for the AI assistant.</li>
              <li>See only your own orders and reservations.</li>
              <li>Leave feedback that feeds the admin analytics.</li>
            </ul>
            <h3 style={{ marginTop: '1rem' }}>Demo accounts</h3>
            <p className="small muted">
              demo@srms.dev / demo1234
              <br />
              admin@srms.dev / demo1234
            </p>
          </aside>
        </div>
      </div>
    );
  }

  /* --------------------------------------------------- profile (authenticated) */
  return (
    <div className="container page">
      <div className="page-header">
        <div>
          <h1>{user.name}</h1>
          <p>
            {user.email} · role: {user.role}
            {user.role === 'admin' && (
              <>
                {' '}· <Link to="/admin">open the admin dashboard</Link>
              </>
            )}
          </p>
        </div>
        <button className="btn small ghost" onClick={signOut}>
          Sign out
        </button>
      </div>

      {profileOpen ? (
        <form className="card form" style={{ marginBottom: '1.2rem' }} onSubmit={saveProfile}>
          <div className="split">
            <FormField id="profile-name" label="Name" value={profile.name || user.name} onChange={(id, value) => setProfile((prev) => ({ ...prev, [id]: value }))} />
            <FormField id="profile-phone" label="Phone" value={profile.phone || user.phone || ''} onChange={(id, value) => setProfile((prev) => ({ ...prev, [id]: value }))} placeholder="+44 20 7946 0999" />
          </div>
          <div className="btn-row">
            <button className="btn primary small" type="submit" disabled={profileBusy}>
              {profileBusy ? 'Saving…' : 'Save changes'}
            </button>
            <button className="btn ghost small" type="button" onClick={() => setProfileOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="btn-row" style={{ marginBottom: '1.2rem' }}>
          <button
            className="btn small"
            onClick={() => {
              setProfile({ name: user.name, phone: user.phone ?? '' });
              setProfileOpen(true);
            }}
          >
            Edit my details
          </button>
        </div>
      )}

      <div className="split">
        <section className="card">
          <h3>Dietary preferences</h3>
          <p className="small muted">
            Used by the AI assistant when it recommends dishes, and a good starting point for menu
            filters.
          </p>
          <div className="checkbox-group">
            {DIETARY_TAGS.map((tag) => (
              <label
                key={tag.id}
                className={`checkbox${preferences.dietary.includes(tag.id) ? ' checked' : ''}`}
              >
                <input type="checkbox" checked={preferences.dietary.includes(tag.id)} onChange={() => togglePreference(tag.id)} />
                {tag.label}
              </label>
            ))}
          </div>

          <h3 style={{ marginTop: '1.2rem' }}>Favourite dishes ({favourites.length})</h3>
          {favourites.length === 0 ? (
            <p className="small muted">
              Tap “☆ Save” on any menu card to keep it here. <Link to="/menu">Go to the menu</Link>
            </p>
          ) : (
            <ul className="small muted">
              {favourites.map((item) => (
                <li key={item.id}>
                  {item.emoji} {item.name} — {formatMoney(item.price)}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          <h3>Recent activity</h3>
          <p className="small muted">
            {myOrders.length} order(s) · {myReservations.length} reservation(s)
          </p>

          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th className="right">Total</th>
                </tr>
              </thead>
              <tbody>
                {myOrders.slice(0, 5).map((order) => (
                  <tr key={order.id}>
                    <td>
                      <Link to={`/order/${order.id}`}>{order.id}</Link>
                    </td>
                    <td>{formatDate(order.createdAt)}</td>
                    <td>
                      <StatusBadge status={order.status} />
                    </td>
                    <td className="right">{formatMoney(order.total)}</td>
                  </tr>
                ))}
                {myOrders.length === 0 && (
                  <tr>
                    <td colSpan={4} className="muted">
                      No orders yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="btn-row" style={{ marginTop: '1rem' }}>
            <Link className="btn small" to="/orders">
              All orders
            </Link>
            <Link className="btn small" to="/reservations">
              My reservations
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
