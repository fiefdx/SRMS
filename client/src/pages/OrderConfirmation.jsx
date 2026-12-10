import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useApp } from '../hooks/useApp';
import useApi from '../hooks/useApi';
import api, { ApiError } from '../services/api';
import { toOrder } from '../services/adapters';
import CartList from '../components/CartList';
import StatusBadge from '../components/StatusBadge';
import StatusTimeline from '../components/StatusTimeline';
import AsyncState from '../components/AsyncState';
import OrderReviewForm from '../components/OrderReviewForm';
import { formatDate, formatMoney } from '../utils/helpers';

/**
 * The receipt page. Three ways to arrive, tried in this order:
 *
 *  1. straight after checkout — the order the POST returned is handed over in the router state;
 *  2. signed in — read back from the API, by id (/order/12) or by reference (/order/ORD-1001);
 *  3. as a guest — the reference plus the email, because that pair is the only credential a guest has.
 *
 * Nothing is invented here: if the API cannot produce the order, the page says so.
 */
export default function OrderConfirmation() {
  const { id } = useParams();
  const location = useLocation();
  const { user, guestOrder, findGuestOrder, cancelOrder, notify } = useApp();

  const handed = location.state?.order ?? null;
  const remembered =
    !user && guestOrder && (guestOrder.reference === id || String(guestOrder.id) === id) ? guestOrder : null;
  const isReference = /^ORD-\d+$/i.test(id);

  const [override, setOverride] = useState(null);
  const [lookup, setLookup] = useState({ reference: isReference ? id : '', email: user?.email ?? '' });
  const [lookupError, setLookupError] = useState('');
  const [found, setFound] = useState(null);
  const [lookingUp, setLookingUp] = useState(false);
  const [reviewing, setReviewing] = useState(false);

  // Only reach for the network when the page was not handed the order and has something to look up.
  const { data, loading, error, reload } = useApi(
    async ({ signal }) => {
      if (found) return found;
      if (isReference) {
        // An account holder can search their own orders by reference; the API scopes it to the token.
        const list = await api.get('/orders', { query: { search: id, limit: 5 }, signal });
        const match = (list.orders ?? []).find((order) => order.reference === id);
        if (!match) throw new ApiError({ status: 404, code: 'NOT_FOUND', message: 'No order of yours has that reference.' });
        return toOrder(match);
      }
      const payload = await api.get(`/orders/${id}`, { signal });
      return toOrder(payload.order);
    },
    [id, found],
    { enabled: Boolean(!handed && !remembered && (user || found)) },
  );

  const order = override ?? handed ?? remembered ?? data;

  const submitLookup = async (event) => {
    event.preventDefault();
    setLookupError('');
    setLookingUp(true);
    try {
      setFound(await findGuestOrder(lookup.reference, lookup.email));
    } catch (lookupProblem) {
      setLookupError(lookupProblem.message);
    } finally {
      setLookingUp(false);
    }
  };

  const handleCancel = async () => {
    try {
      const updated = await cancelOrder(order);
      setOverride(updated);
      notify(`Order ${updated.reference} cancelled.`, 'info');
    } catch (cancelError) {
      notify(cancelError.message, 'error');
    }
  };

  /* ------------------------------------------------- guest: prove which order it is */
  if (!order && !user && !handed && !remembered) {
    return (
      <div className="container page">
        <div className="page-header">
          <div>
            <h1>Look up an order</h1>
            <p>
              Guest orders are not listed by name or by browser — the order reference and the email it
              was placed with are what prove it is yours.
            </p>
          </div>
        </div>
        <form className="card form" onSubmit={submitLookup}>
          <div className="field">
            <label htmlFor="reference">Order reference</label>
            <input
              id="reference"
              className="input"
              value={lookup.reference}
              onChange={(event) => setLookup((prev) => ({ ...prev, reference: event.target.value }))}
              placeholder="ORD-1001"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="email">Email used on the order</label>
            <input
              id="email"
              className="input"
              type="email"
              value={lookup.email}
              onChange={(event) => setLookup((prev) => ({ ...prev, email: event.target.value }))}
              required
            />
          </div>
          {lookupError && <p className="error">{lookupError}</p>}
          <button className="btn primary" type="submit" disabled={lookingUp}>
            {lookingUp ? 'Looking…' : 'Find my order'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="container page">
      <AsyncState
        loading={loading}
        error={error}
        onRetry={reload}
        empty={!order}
        loadingLabel="Loading the order…"
        errorLabel="This order could not be loaded."
        emptyText={`Order ${id} was not found.`}
      >
        {order && (
          <>
            <div className="page-header">
              <div>
                <h1>
                  {order.status === 'cancelled'
                    ? 'Order cancelled'
                    : order.status === 'delivered'
                      ? 'Order delivered'
                      : 'Order confirmed 🎉'}
                </h1>
                <p>
                  Order <strong>{order.reference}</strong> placed {formatDate(order.createdAt)} for{' '}
                  {order.type === 'delivery'
                    ? `delivery to ${order.address}`
                    : `pickup${order.pickupTime ? ` at ${String(order.pickupTime).slice(11, 16)}` : ''}`}
                  . Keep the reference: with your email it is how you find this order again.
                </p>
              </div>
              <StatusBadge status={order.status} />
            </div>

            <div className="split">
              <section className="card">
                <h3>Items — priced by the API</h3>
                <CartList items={order.items} compact emptyMessage="This order has no items." />
                <div className="totals">
                  <div className="row">
                    <span className="muted">Subtotal</span>
                    <span>{formatMoney(order.subtotal)}</span>
                  </div>
                  <div className="row">
                    <span className="muted">Delivery</span>
                    <span>{order.deliveryFee > 0 ? formatMoney(order.deliveryFee) : 'Free'}</span>
                  </div>
                  <div className="row">
                    <span className="muted">Tax</span>
                    <span>{formatMoney(order.tax)}</span>
                  </div>
                  <div className="row grand">
                    <span>Total</span>
                    <span>{formatMoney(order.total)}</span>
                  </div>
                </div>
                <p className="small muted" style={{ marginTop: '0.6rem' }}>
                  These are the menu prices captured at the moment of ordering. An admin changing a price
                  later does not rewrite this receipt.
                </p>
              </section>

              <section className="card">
                <h3>Status</h3>
                <StatusTimeline status={order.status} />

                {order.notes && (
                  <p className="small muted" style={{ marginTop: '0.8rem' }}>
                    <strong>Your note:</strong> {order.notes}
                  </p>
                )}

                <p className="small muted" style={{ marginTop: '0.8rem' }}>
                  Confirmation on file for {order.email || 'the email you gave'}.
                </p>

                <div className="btn-row">
                  <Link className="btn" to="/orders">
                    Track all my orders
                  </Link>
                  {order.status === 'pending' && (
                    <button className="btn danger small" onClick={handleCancel}>
                      Cancel order
                    </button>
                  )}
                  {/* Was a link to /orders, which just moved the problem somewhere else. The review is
                      written here, against this order: the API takes it by id for an account order and by
                      reference + email for a guest's, and the form does not need to know which. */}
                  {order.status === 'delivered' && !order.feedback && (
                    <button className="btn small" type="button" onClick={() => setReviewing((prev) => !prev)}>
                      {reviewing ? 'Not now' : 'Leave feedback'}
                    </button>
                  )}
                  {order.feedback && (
                    <span className="small muted">
                      Reviewed {'★'.repeat(order.feedback.rating)}
                    </span>
                  )}
                  <Link className="btn ghost" to="/menu">
                    Order again
                  </Link>
                </div>
                {order.feedback && (
                  <p className="small muted" style={{ marginTop: '0.6rem' }}>
                    {order.feedback.comment}
                  </p>
                )}
                {reviewing && <OrderReviewForm order={order} onDone={() => setReviewing(false)} />}
                {order.status === 'preparing' && (
                  <p className="small muted" style={{ marginTop: '0.6rem' }}>
                    The kitchen has started, so this order can no longer be cancelled — that is the API's
                    rule, not the button's.
                  </p>
                )}
              </section>
            </div>
          </>
        )}
      </AsyncState>
    </div>
  );
}
