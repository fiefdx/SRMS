import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../../hooks/useApp';
import useApi from '../../hooks/useApi';
import api from '../../services/api';
import { toOrder } from '../../services/adapters';
import StatusBadge from '../../components/StatusBadge';
import AsyncState from '../../components/AsyncState';
import { formatDate, formatMoney } from '../../utils/helpers';

const FALLBACK_FLOW = { pending: ['preparing'], preparing: ['ready'], ready: ['delivered'], delivered: [], cancelled: [] };

/**
 * The kitchen's working list.
 *
 * The filters run on the server: `?status=preparing&search=ORD-10` is applied in SQL, so the kitchen can
 * find an order by reference, customer name or phone without the browser having downloaded the whole
 * history first. The status list itself comes from GET /api/restaurant, so this page cannot offer a
 * transition the API would reject.
 */
export default function AdminOrders() {
  const { notify } = useApp();
  const [statusFilter, setStatusFilter] = useState('');
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');

  /* Typing should not fire a query per keystroke. */
  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchDraft.trim()), 350);
    return () => clearTimeout(timer);
  }, [searchDraft]);

  const meta = useApi(({ signal }) => api.get('/restaurant', { signal }), []);
  const flow = meta.data?.restaurant?.orderStatusFlow ?? FALLBACK_FLOW;
  const statuses = Object.keys(flow);

  const list = useApi(
    ({ signal }) =>
      api.get('/orders', {
        query: {
          limit: 50,
          order: 'desc',
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(search ? { search } : {}),
        },
        signal,
      }),
    [statusFilter, search],
  );

  /* Rows the kitchen has just moved: shown immediately, and replaced by the server's copy on the next
     query, so the optimistic row never outlives the request that produced it. */
  const [overrides, setOverrides] = useState({});
  const orders = (list.data?.orders ?? []).map((row) => overrides[row.id] ?? toOrder(row));

  /**
   * A status change is a PATCH; the API answers with the row as it now stands, which is written back into
   * this list. An illegal jump (delivered -> pending) comes back as 409 and is shown as the API wrote it.
   */
  const setStatus = async (order, status) => {
    try {
      const result = await api.patch(`/orders/${order.id}/status`, { status });
      const updated = toOrder(result.order);
      setOverrides((prev) => ({ ...prev, [updated.id]: updated }));
      notify(`${updated.reference} moved to “${updated.status}”.`);
    } catch (error) {
      notify(error.message, 'error');
    }
  };

  const advance = (order) => {
    const next = (flow[order.status] ?? [])[0];
    if (!next) {
      notify(`${order.reference} is already at the end of the kitchen flow.`, 'info');
      return;
    }
    setStatus(order, next);
  };

  return (
    <div className="grid" style={{ gap: '1.25rem' }}>
      <div className="card tight">
        <div className="card-heading">
          <h3>Incoming orders</h3>
          <div className="btn-row">
            <button
              className={`tab${statusFilter === '' ? ' active' : ''}`}
              onClick={() => setStatusFilter('')}
            >
              all
            </button>
            {statuses.map((status) => (
              <button
                key={status}
                className={`tab${statusFilter === status ? ' active' : ''}`}
                onClick={() => setStatusFilter(status)}
              >
                {status}
              </button>
            ))}
          </div>
        </div>
        <div className="btn-row" style={{ marginTop: '0.6rem' }}>
          <input
            className="input"
            value={searchDraft}
            onChange={(event) => setSearchDraft(event.target.value)}
            placeholder="reference, customer name or phone"
            aria-label="Search orders"
          />
          <button className="btn small ghost" onClick={() => list.reload()}>
            Refresh
          </button>
        </div>
        <p className="small muted">
          Filtering happens in MySQL, not in the browser: the kitchen can search the whole history without
          downloading it.
        </p>
      </div>

      <section className="card">
        <AsyncState
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          empty={orders.length === 0}
          loadingLabel="Loading orders…"
          errorLabel="Orders could not be loaded."
          emptyText={`No ${statusFilter || ''} orders${search ? ` matching “${search}”` : ''}.`}
        >
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Customer</th>
                  <th>Items</th>
                  <th className="right">Total</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td>
                      <Link to={`/order/${order.id}`}>{order.reference}</Link>
                      <div className="small muted">
                        {formatDate(order.createdAt)} · {order.type}
                        {order.type === 'delivery'
                          ? ` → ${order.address}`
                          : ` @ ${order.pickupTime || 'counter'}`}
                      </div>
                    </td>
                    <td>
                      {order.customerName}
                      <div className="small muted">{order.phone}</div>
                    </td>
                    <td>
                      <ul className="small">
                        {order.items.map((line) => (
                          <li key={line.id}>
                            {line.quantity}× {line.name}
                          </li>
                        ))}
                      </ul>
                      {order.notes && <div className="small muted">“{order.notes}”</div>}
                    </td>
                    <td className="right">{formatMoney(order.total)}</td>
                    <td>
                      <StatusBadge status={order.status} />
                    </td>
                    <td>
                      <div className="btn-row">
                        <select
                          className="select auto"
                          value={order.status}
                          onChange={(event) => setStatus(order, event.target.value)}
                          aria-label={`Status of ${order.reference}`}
                        >
                          {statuses.map((status) => (
                            <option key={status} value={status}>
                              {status}
                            </option>
                          ))}
                        </select>
                        <button
                          className="btn small"
                          onClick={() => advance(order)}
                          disabled={(flow[order.status] ?? []).length === 0}
                        >
                          Advance
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted" style={{ marginTop: '0.75rem' }}>
            {list.data?.total ?? orders.length} order(s) match this filter, showing{' '}
            {list.data?.limit ?? orders.length}.
          </p>
        </AsyncState>
      </section>
    </div>
  );
}
