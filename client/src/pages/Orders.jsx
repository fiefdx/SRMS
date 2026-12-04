import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../hooks/useApp';
import StatusBadge from '../components/StatusBadge';
import StatusTimeline from '../components/StatusTimeline';
import AsyncState from '../components/AsyncState';
import { formatDate, formatMoney, pluralise } from '../utils/helpers';

const RATINGS = [1, 2, 3, 4, 5];

export default function Orders() {
  const {
    myOrders,
    user,
    ordersLoading,
    ordersError,
    reloadOrders,
    cancelOrder,
    notify,
    addFeedback,
    findGuestOrder,
  } = useApp();
  const [feedbackFor, setFeedbackFor] = useState(null);
  const [draft, setDraft] = useState({ rating: 5, comment: '' });
  const [errors, setErrors] = useState({});
  const [savingFeedback, setSavingFeedback] = useState(false);
  const [guestLookup, setGuestLookup] = useState({ reference: '', email: '' });
  const [lookupError, setLookupError] = useState('');

  /**
   * Signed in: GET /orders already returned exactly this customer's rows - the scoping happens in SQL,
   * not in the browser. Signed out there is no list to ask for, so an order is looked up with its
   * reference and the email, which is the only proof a guest can give.
   */
  const visibleOrders = myOrders;

  const lookupGuest = async (event) => {
    event.preventDefault();
    setLookupError('');
    try {
      await findGuestOrder(guestLookup.reference, guestLookup.email);
      notify('Order found.');
    } catch (problem) {
      setLookupError(problem.message);
    }
  };

  const handleFeedbackChange = (field, value) => {
    setDraft((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
  };

  const submitFeedback = async (event) => {
    event.preventDefault();
    const nextErrors = {};
    if (!draft.rating) nextErrors.rating = 'Choose a rating from 1 to 5.';
    if (draft.comment.trim().length < 10) nextErrors.comment = 'Please write at least 10 characters.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const order = myOrders.find((o) => o.id === feedbackFor);
    setSavingFeedback(true);
    try {
      // POST /orders/:id/feedback (or the guest reference route). The AI pass labels the sentiment later.
      await addFeedback(order, { rating: Number(draft.rating), comment: draft.comment.trim() });
      setFeedbackFor(null);
      setDraft({ rating: 5, comment: '' });
      notify('Thanks! Your review is stored and feeds the admin feedback analysis.');
    } catch (problem) {
      setErrors(problem.fieldErrors ?? {});
      notify(problem.message, 'error');
    } finally {
      setSavingFeedback(false);
    }
  };

  const cancel = async (order) => {
    try {
      await cancelOrder(order);
      notify(`Order ${order.reference} cancelled.`, 'info');
    } catch (problem) {
      // The kitchen may already have started; that refusal is shown as the API wrote it.
      notify(problem.message, 'error');
    }
  };

  return (
    <div className="container page">
      <div className="page-header">
        <div>
          <h1>My orders</h1>
          <p>
            {user
              ? `Order history for ${user.email}.`
              : 'Signed out: only the orders placed in this browser are listed here. Sign in to see an account history.'}
          </p>
        </div>
        <Link className="btn small" to="/menu">
          New order
        </Link>
      </div>

      {!user && (
        <form className="card form" onSubmit={lookupGuest}>
          <h3>Look up an order you placed as a guest</h3>
          <p className="small muted">
            The reference from your confirmation plus the email you gave. There is no guest list of other
            orders - that would be somebody else's history.
          </p>
          <div className="field-row">
            <div className="field">
              <label htmlFor="guest-reference">Reference</label>
              <input
                id="guest-reference"
                className="input"
                value={guestLookup.reference}
                onChange={(event) => setGuestLookup((prev) => ({ ...prev, reference: event.target.value }))}
                placeholder="ORD-1001"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="guest-email">Email</label>
              <input
                id="guest-email"
                className="input"
                type="email"
                value={guestLookup.email}
                onChange={(event) => setGuestLookup((prev) => ({ ...prev, email: event.target.value }))}
                required
              />
            </div>
          </div>
          {lookupError && <p className="error">{lookupError}</p>}
          <button className="btn small primary" type="submit">
            Find order
          </button>
        </form>
      )}

      <AsyncState
        loading={ordersLoading}
        error={ordersError}
        onRetry={reloadOrders}
        empty={visibleOrders.length === 0}
        loadingLabel="Loading your orders…"
        errorLabel="Your orders could not be loaded."
        emptyText="No orders yet. Add dishes from the menu and check out."
      >
        <div className="grid">
          {visibleOrders.map((order) => {
            // The review travels with the order now, so there is nothing else to fetch.
            const orderFeedback = order.feedback;
            return (
              <article className="card" key={order.id}>
                <div className="card-heading">
                  <div>
                    <h3>
                      {order.reference} · {pluralise(order.items.reduce((s, i) => s + i.quantity, 0), 'item')}
                    </h3>
                    <span className="small muted">
                      {formatDate(order.createdAt)} · {order.type} · {order.customerName}
                    </span>
                  </div>
                  <div className="right">
                    <StatusBadge status={order.status} />
                    <div className="stat-value" style={{ fontSize: '1.1rem' }}>
                      {formatMoney(order.total)}
                    </div>
                  </div>
                </div>

                <p className="small muted">
                  {order.items.map((item) => `${item.quantity}× ${item.name}`).join(', ')}
                </p>

                <StatusTimeline status={order.status} />

                <div className="btn-row" style={{ marginTop: '0.9rem' }}>
                  <Link className="btn small" to={`/order/${order.reference}`}>
                    View details
                  </Link>
                  {order.status === 'pending' && (
                    <button className="btn small danger" onClick={() => cancel(order)}>
                      Cancel
                    </button>
                  )}
                  {/* A cancelled order was never eaten, and a guest order has no account to attribute a
                      review to - the API refuses both, so neither offers the button. */}
                  {user && order.status !== 'cancelled' && (
                    <button
                      className="btn small ghost"
                      onClick={() => setFeedbackFor(order.id)}
                      disabled={Boolean(orderFeedback)}
                    >
                      {orderFeedback ? 'Feedback left' : 'Leave feedback'}
                    </button>
                  )}
                </div>

                {orderFeedback && (
                  <p className="small muted" style={{ marginTop: '0.6rem' }}>
                    <span className="rating">{'★'.repeat(orderFeedback.rating)}</span>{' '}
                    {orderFeedback.comment}
                  </p>
                )}

                {feedbackFor === order.id && (
                  <form className="card tight form" style={{ marginTop: '0.8rem' }} onSubmit={submitFeedback}>
                    <div className="field">
                      <label htmlFor={`rating-${order.id}`}>Rating</label>
                      <select
                        id={`rating-${order.id}`}
                        className="select"
                        value={draft.rating}
                        onChange={(event) => handleFeedbackChange('rating', event.target.value)}
                      >
                        {RATINGS.map((value) => (
                          <option key={value} value={value}>
                            {value} star{value > 1 ? 's' : ''}
                          </option>
                        ))}
                      </select>
                      {errors.rating && <span className="error">{errors.rating}</span>}
                    </div>

                    <div className="field">
                      <label htmlFor={`comment-${order.id}`}>How was it?</label>
                      <textarea
                        id={`comment-${order.id}`}
                        className="textarea"
                        value={draft.comment}
                        onChange={(event) => handleFeedbackChange('comment', event.target.value)}
                        placeholder="Food quality, delivery time, presentation…"
                      />
                      {errors.comment && <span className="error">{errors.comment}</span>}
                    </div>

                    <div className="btn-row">
                      <button className="btn primary small" type="submit" disabled={savingFeedback}>
                        {savingFeedback ? 'Sending…' : 'Submit feedback'}
                      </button>
                      <button className="btn ghost small" type="button" onClick={() => setFeedbackFor(null)}>
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </article>
            );
          })}
        </div>
      </AsyncState>
    </div>
  );
}
