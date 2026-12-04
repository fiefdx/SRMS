import { Link } from 'react-router-dom';
import { useApp } from '../hooks/useApp';
import StatusBadge from '../components/StatusBadge';
import AsyncState from '../components/AsyncState';
import { formatDate, pluralise } from '../utils/helpers';

/**
 * The customer's own bookings. GET /api/reservations already returns exactly the rows the token may see,
 * so nothing here filters by name or email — an account cannot accidentally be shown somebody else's
 * table, because the browser is not the one deciding what is yours.
 */
export default function Reservations() {
  const {
    myReservations,
    reservationsLoading,
    reservationsError,
    reloadReservations,
    updateReservationStatus,
    clearGuestReservation,
    user,
    notify,
  } = useApp();

  const visible = myReservations;
  const upcoming = visible.filter((r) => r.status === 'pending' || r.status === 'approved');
  const finished = visible.filter((r) => r.status === 'cancelled' || r.status === 'completed');

  const cancel = async (reservation) => {
    try {
      await updateReservationStatus(reservation.id, 'cancelled');
      notify(`Booking ${reservation.reference} cancelled.`, 'info');
    } catch (error) {
      // e.g. "A completed booking can no longer be cancelled" — the API's wording, because it is the rule.
      notify(error.message, 'error');
    }
  };

  return (
    <div className="container page">
      <div className="page-header">
        <div>
          <h1>Reservations</h1>
          <p>
            Your bookings and event requests. A booking stays <strong>pending</strong> until the restaurant
            approves it, and you can cancel it up to that point — after that only the restaurant can change
            it.
          </p>
        </div>
        <Link className="btn primary" to="/reserve">
          New reservation
        </Link>
      </div>

      {!user && visible.length > 0 && (
        <p className="banner">
          This is the booking you just made in this browser. Sign in and the API can list every booking
          attached to your account; a booking made as a guest has nothing to prove it is yours, so it
          cannot be looked up afterwards.
        </p>
      )}

      <AsyncState
        loading={reservationsLoading}
        error={reservationsError}
        onRetry={reloadReservations}
        empty={visible.length === 0}
        loadingLabel="Loading your bookings…"
        errorLabel="Your bookings could not be loaded."
        emptyText="No reservations yet. Book a table for your next visit."
      >
        <div className="grid grid-2">
          {upcoming.map((reservation) => (
            <article className="card" key={reservation.id}>
              <div className="card-heading">
                <div>
                  <h3>
                    {reservation.type === 'standard' ? 'Table' : reservation.type} · {reservation.date}{' '}
                    {reservation.time}
                    {reservation.endTime ? `–${reservation.endTime}` : ''}
                  </h3>
                  <span className="small muted">
                    {pluralise(reservation.guests, 'guest')} · {reservation.tableLabel || 'table to be assigned'} ·{' '}
                    {reservation.customerName}
                  </span>
                </div>
                <StatusBadge status={reservation.status} />
              </div>

              {reservation.occasion && (
                <p className="small muted">
                  <strong>Occasion:</strong> {reservation.occasion}
                </p>
              )}
              {reservation.requirements && (
                <p className="small muted">
                  <strong>Requirements:</strong> {reservation.requirements}
                </p>
              )}

              <p className="small muted">
                Reference {reservation.reference} · requested {formatDate(reservation.createdAt)} ·
                confirmation sent to {reservation.email || 'the address on the booking'}
              </p>

              <div className="btn-row">
                {reservation.status === 'approved' ? (
                  <span className="chip accent">Confirmed — see you soon</span>
                ) : (
                  <span className="chip">Waiting for the restaurant to approve</span>
                )}
                {user && (
                  <button className="btn small danger" onClick={() => cancel(reservation)}>
                    Cancel booking
                  </button>
                )}
              </div>
            </article>
          ))}

          {finished.map((reservation) => (
            <article className="card" key={reservation.id}>
              <div className="card-heading">
                <div>
                  <h3>
                    {reservation.type === 'standard' ? 'Table' : reservation.type} · {reservation.date}{' '}
                    {reservation.time}
                  </h3>
                  <span className="small muted">
                    {reservation.reference} · {reservation.status}
                  </span>
                </div>
                <StatusBadge status={reservation.status} />
              </div>
              <div className="btn-row">
                <Link className="btn small ghost" to="/reserve">
                  Book again
                </Link>
                {/* A customer never deletes a booking — cancelling is the customer's move, deleting is the
                    restaurant's. For a guest booking this only forgets this browser's copy. */}
                {!user && (
                  <button
                    className="btn small danger"
                    onClick={() => {
                      clearGuestReservation();
                      notify('Removed from this browser. The restaurant still holds the booking.', 'info');
                    }}
                  >
                    Forget in this browser
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      </AsyncState>
    </div>
  );
}
