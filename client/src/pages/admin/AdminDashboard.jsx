import { Link } from 'react-router-dom';
import { useApp } from '../../hooks/useApp';
import useApi from '../../hooks/useApi';
import api from '../../services/api';
import StatCard from '../../components/StatCard';
import BarChart from '../../components/BarChart';
import StatusBadge from '../../components/StatusBadge';
import AsyncState from '../../components/AsyncState';
import { formatDate, formatMoney } from '../../utils/helpers';

/**
 * The restaurant's own numbers, counted by the database.
 *
 * Every figure on this screen comes from one call, GET /api/admin/stats, which answers with SQL
 * aggregates (COUNT, SUM, GROUP BY) rather than with rows the browser then adds up. Two reasons: the
 * alternative pulls every order into the client to total it, and it only ever counts what the client was
 * allowed to see — an admin with a paginated order list would be reporting on page one.
 */
export default function AdminDashboard() {
  const { orders, menuItems, reloadMenu, notify } = useApp();
  const stats = useApi(({ signal }) => api.get('/admin/stats', { query: { days: 7 }, signal }), []);
  const brief = useApi(({ signal }) => api.get('/admin/feedback/summary', { signal }), []);

  const data = stats.data;
  const recentOrders = orders.slice(0, 5);
  const unavailable = menuItems.filter((item) => !item.available);

  return (
    <div className="grid" style={{ gap: '1.25rem' }}>
      <div className="btn-row">
        <button
          className="btn small ghost"
          onClick={() => {
            stats.reload();
            brief.reload();
            reloadMenu();
            notify('Counts re-read from the database.', 'info');
          }}
        >
          Reload from server
        </button>
        <span className="small muted">
          These are aggregate queries over MySQL, not totals computed in the browser. To put the demo data
          back, run <code>npm run db:reset</code> in the server folder.
        </span>
      </div>

      <AsyncState
        loading={stats.loading}
        error={stats.error}
        onRetry={stats.reload}
        loadingLabel="Counting the last seven days…"
        errorLabel="The statistics could not be loaded."
      >
        {data && (
          <>
            <section className="grid grid-4">
              <StatCard
                label={`Orders (${data.periodDays} days)`}
                value={data.orders.total}
                hint={`${data.orders.active} still running · ${data.orders.awaitingKitchen} waiting for the kitchen`}
              />
              <StatCard
                label="Revenue"
                value={formatMoney(data.orders.revenue)}
                hint={`average order ${formatMoney(data.orders.averageOrder)}`}
              />
              <StatCard
                label="Bookings"
                value={data.reservations.total}
                hint={`${data.reservations.pending} awaiting approval · ${data.reservations.today} today`}
              />
              <StatCard
                label="Reviews"
                value={data.feedback.reviews}
                hint={`average ${data.feedback.averageRating.toFixed(1)} / 5 · ${data.feedback.positive} positive, ${data.feedback.negative} negative`}
              />
            </section>

            <section className="card">
              <div className="card-heading">
                <h3>Orders and revenue per day</h3>
                <span className="small muted">
                  {data.revenueSeries.reduce((sum, day) => sum + day.orders, 0)} orders ·{' '}
                  {formatMoney(data.revenueSeries.reduce((sum, day) => sum + day.revenue, 0))}
                </span>
              </div>
              <BarChart
                data={data.revenueSeries.map((day) => ({
                  label: day.day.slice(5),
                  value: day.orders,
                  revenue: day.revenue,
                }))}
              />
            </section>

            <div className="grid grid-2">
              <section className="card">
                <div className="card-heading">
                  <h3>Most ordered dishes</h3>
                  <span className="small muted">counted from order lines, so it updates itself</span>
                </div>
                {data.popularItems.length === 0 ? (
                  <p className="small muted">No orders recorded in this period.</p>
                ) : (
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Dish</th>
                        <th className="right">Quantity</th>
                        <th className="right">Revenue</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.popularItems.map((entry) => (
                        <tr key={entry.name}>
                          <td>{entry.name}</td>
                          <td className="right">{entry.quantity}</td>
                          <td className="right">{formatMoney(entry.revenue)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>

              <section className="card">
                <div className="card-heading">
                  <h3>Where the orders are</h3>
                  <span className="small muted">GROUP BY status</span>
                </div>
                <table className="data">
                  <thead>
                    <tr>
                      <th>Status</th>
                      <th className="right">Orders</th>
                      <th className="right">Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.statusBreakdown.map((entry) => (
                      <tr key={entry.status}>
                        <td>
                          <StatusBadge status={entry.status} />
                        </td>
                        <td className="right">{entry.orders}</td>
                        <td className="right">{formatMoney(entry.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="small muted" style={{ marginTop: '0.75rem' }}>
                  Bookings by type:{' '}
                  {data.reservations.byType.length > 0
                    ? data.reservations.byType.map((row) => `${row.type} ${row.bookings}`).join(', ')
                    : 'none yet'}
                  .
                </p>
              </section>
            </div>

            <section className="card">
              <div className="card-heading">
                <h3>What customers are saying</h3>
                <Link to="/admin/feedback">All reviews and the AI brief →</Link>
              </div>
              <div className="chip-row">
                {data.feedback.bySentiment.length === 0 ? (
                  <span className="chip">no labelled reviews yet</span>
                ) : (
                  data.feedback.bySentiment.map((row) => (
                    <span key={String(row.sentiment)} className="chip accent">
                      {row.sentiment ?? 'unlabelled'}: {row.reviews}
                    </span>
                  ))
                )}
              </div>
              {brief.data && (
                <p className="small" style={{ marginTop: '0.75rem' }}>
                  {brief.data.text}
                </p>
              )}
              {brief.data && (
                <p className="small muted" style={{ marginTop: '0.4rem' }}>
                  Brief generated by {brief.data.generatedBy} over {brief.data.reviews} review(s).
                </p>
              )}
            </section>
          </>
        )}
      </AsyncState>

      <section className="card">
        <div className="card-heading">
          <h3>Latest orders</h3>
          <Link to="/admin/orders">Manage all orders →</Link>
        </div>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Order</th>
                <th>Customer</th>
                <th>Type</th>
                <th>Status</th>
                <th className="right">Total</th>
              </tr>
            </thead>
            <tbody>
              {recentOrders.map((order) => (
                <tr key={order.id}>
                  <td>
                    <Link to={`/order/${order.id}`}>{order.reference}</Link>
                    <div className="small muted">{formatDate(order.createdAt)}</div>
                  </td>
                  <td>{order.customerName}</td>
                  <td>{order.type}</td>
                  <td>
                    <StatusBadge status={order.status} />
                  </td>
                  <td className="right">{formatMoney(order.total)}</td>
                </tr>
              ))}
              {recentOrders.length === 0 && (
                <tr>
                  <td colSpan={5} className="muted">
                    No orders yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <div className="card-heading">
          <h3>Menu availability</h3>
          <Link to="/admin/menu">Edit menu →</Link>
        </div>
        <p className="small muted">
          {menuItems.length} items, {unavailable.length} marked unavailable.
          {unavailable.length > 0 && <> Unavailable: {unavailable.map((item) => item.name).join(', ')}.</>}
        </p>
      </section>
    </div>
  );
}
