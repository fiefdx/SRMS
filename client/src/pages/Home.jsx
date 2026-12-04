import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../hooks/useApp';
import MenuCard from '../components/MenuCard';
import AsyncState from '../components/AsyncState';
import api from '../services/api';
import useApi from '../hooks/useApi';
import { RESTAURANT_INFO } from '../data/aiKnowledgeBase';

const STEPS = [
  {
    title: '1. Browse the menu',
    text: 'Filter by category, dietary requirement or price and read ingredients before you order.',
  },
  {
    title: '2. Order for delivery or pickup',
    text: 'Manage the cart, check out with a validated form and follow the status of your order.',
  },
  {
    title: '3. Book a table or an event',
    text: 'Reserve a table for a date and time, or request a birthday party or corporate gathering.',
  },
  {
    title: '4. Ask the AI assistant',
    text: 'Ask about specials, allergens, prices or what you ordered last time.',
  },
];


/**
 * Collapse consecutive days that share their hours into one row ("Tuesday – Thursday  12:00 – 22:00").
 * The API publishes one entry per day, because that is the shape a rule needs; a list of seven lines is
 * the shape a person needs, so the grouping belongs here rather than in the endpoint.
 */
function groupHours(openingHours = []) {
  const rows = [];
  for (const entry of openingHours) {
    const hours = entry.open === null ? 'Closed' : `${entry.open} – ${entry.close}`;
    const last = rows[rows.length - 1];
    if (last && last.hours === hours && last.end + 1 === entry.index) {
      last.end = entry.index;
      last.label = last.start === entry.index ? last.label : `${last.startDay} – ${entry.day}`;
      continue;
    }
    rows.push({ label: entry.day, hours, start: entry.index, end: entry.index, startDay: entry.day });
  }
  return rows;
}

export default function Home() {
  const { menuItems, menuLoading, menuError, reloadMenu, addToCart, notify, openAssistant } = useApp();

  /*
   * Opening hours and charges come from the server, because the server is what enforces them. The page
   * used to carry its own copy, which drifted: it advertised Sunday from 12:30 while the booking rule
   * refused anything before 16:00, and Friday closing at 23:30 against the server's 23:00. Nothing here
   * falls back to the old static numbers when the API is down, because a confidently wrong timetable is
   * worse than none - the customer finds out at the door, or in a 422.
   */
  const {
    data: venue,
    loading: venueLoading,
    error: venueError,
    reload: reloadVenue,
  } = useApi(({ signal }) => api.get('/restaurant', { signal, auth: false }).then((res) => res.restaurant), []);

  // Derived data with useMemo: recalculated only when the menu coming back from the API changes.
  const specials = useMemo(() => menuItems.filter((item) => item.todaySpecial), [menuItems]);
  // "Popular" is not a flag anybody sets: it is counted from real order lines by the API.
  const popular = useMemo(
    () =>
      menuItems
        .filter((item) => item.available && Number(item.popularity) > 0)
        .sort((a, b) => Number(b.popularity) - Number(a.popularity))
        .slice(0, 4),
    [menuItems],
  );

  const handleAdd = (item) => {
    addToCart(item);
    notify(`${item.name} added to your cart.`);
  };

  return (
    <div className="container page">
      <section className="hero">
        <span className="kicker">{RESTAURANT_INFO.tagline}</span>
        <h1>{RESTAURANT_INFO.name} Smart Restaurant Management System</h1>
        <p className="muted">
          Browse the full menu, order for delivery or pickup, book a table or a private event and ask
          our AI assistant anything about the restaurant. Administrators get a dashboard to manage the
          menu, follow orders and approve bookings.
        </p>
        <div className="btn-row">
          <Link className="btn primary" to="/menu">Browse the menu</Link>
          <Link className="btn" to="/reserve">Book a table</Link>
          <button className="btn" onClick={openAssistant}>
            Ask the AI assistant
          </button>
        </div>
      </section>

      <section style={{ marginTop: '2rem' }}>
        <div className="card-heading">
          <h2>Today&apos;s specials</h2>
          <span className="muted small">Updated by the admin dashboard in real time</span>
        </div>
        <AsyncState
          loading={menuLoading}
          error={menuError}
          onRetry={reloadMenu}
          empty={specials.length === 0}
          loadingLabel="Loading today's specials…"
          errorLabel="The menu service did not answer."
          emptyText="No specials set for today."
        >
          <div className="grid grid-2">
            {specials.map((item) => (
              <MenuCard key={item.id} item={item} onAdd={handleAdd} />
            ))}
          </div>
        </AsyncState>
      </section>

      <section style={{ marginTop: '2rem' }}>
        <div className="card-heading">
          <h2>Popular right now</h2>
          <Link to="/menu">See the full menu →</Link>
        </div>
        <AsyncState
          loading={menuLoading}
          error={menuError}
          onRetry={reloadMenu}
          empty={popular.length === 0}
          emptyText="Nothing ordered yet — popularity is counted from real orders, so it appears as soon as the first orders arrive."
        >
          <div className="grid grid-2">
            {popular.map((item) => (
              <MenuCard key={item.id} item={item} onAdd={handleAdd} />
            ))}
          </div>
        </AsyncState>
      </section>

      <section className="split" style={{ marginTop: '2rem' }}>
        <div className="card">
          <h3>How it works</h3>
          <ul className="grid grid-2">
            {STEPS.map((step) => (
              <li key={step.title}>
                <strong>{step.title}</strong>
                <p className="muted small">{step.text}</p>
              </li>
            ))}
          </ul>
        </div>

        <div className="card">
          <h3>Visit us</h3>
          <p className="small muted">{RESTAURANT_INFO.address}</p>
          <AsyncState
            loading={venueLoading}
            error={venueError}
            onRetry={reloadVenue}
            loadingLabel="Loading the opening hours from the restaurant…"
            errorLabel="The opening hours and charges could not be loaded."
          >
            {/* `venue` is null while the first request is in flight: children of AsyncState are built
                eagerly whether or not they get rendered, so they have to be null-safe themselves. */}
            {venue && (
              <ul className="small muted">
                {groupHours(venue.openingHours.map((entry, index) => ({ ...entry, index }))).map((row) => (
                  <li key={row.label}>
                    {row.label}: {row.hours}
                  </li>
                ))}
              </ul>
            )}
            {venue && (
              <p className="small muted" style={{ marginTop: '0.75rem' }}>
                Delivery within {RESTAURANT_INFO.delivery.radius} — {venue.pricing.currency}
              {venue.pricing.deliveryFee.toFixed(2)} (free over{' '}
              {venue.pricing.currency}
              {venue.pricing.freeDeliveryFrom.toFixed(2)}), usually {venue.eta.delivery}. Pickup ready in{' '}
                {venue.eta.pickup}. Prices include no service charge; {Math.round(venue.pricing.taxRate * 100)}% tax
                is added at checkout.
              </p>
            )}
          </AsyncState>
          <Link className="btn small" to="/account">Create an account / sign in</Link>
        </div>
      </section>
    </div>
  );
}
