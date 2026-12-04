import { useState } from 'react';
import { useApp } from '../../hooks/useApp';
import useApi from '../../hooks/useApi';
import api from '../../services/api';
import { toReservation } from '../../services/adapters';
import StatusBadge from '../../components/StatusBadge';
import AsyncState from '../../components/AsyncState';
import { formatDate, pluralise } from '../../utils/helpers';

const STATUSES = ['pending', 'approved', 'completed', 'cancelled'];
const TYPES = ['standard', 'birthday', 'corporate', 'group'];

/**
 * The restaurant's booking diary.
 *
 * The filters are query parameters, so `?status=pending` is resolved by MySQL: an administrator looking at
 * tonight's waiting list is not filtering a list the browser already downloaded. Approving, cancelling and
 * deleting all go through the API, and each refusal (a completed booking cannot be cancelled) arrives as
 * the server's own sentence.
 */
export default function AdminReservations() {
  const { notify } = useApp();
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [overrides, setOverrides] = useState({});

  const list = useApi(
    ({ signal }) =>
      api.get('/reservations', {
        query: {
          limit: 100,
          order: 'asc',
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(typeFilter ? { type: typeFilter } : {}),
        },
        signal,
      }),
    [statusFilter, typeFilter],
  );

  const reservations = (list.data?.reservations ?? []).map((row) => overrides[row.id] ?? toReservation(row));

  const setStatus = async (reservation, status) => {
    try {
      const result = await api.patch(`/reservations/${reservation.id}/status`, { status });
      const updated = toReservation(result.reservation);
      setOverrides((prev) => ({ ...prev, [updated.id]: updated }));
      notify(
        status === 'approved'
          ? `${updated.reference} approved. The customer sees it under “My reservations”.`
          : `${updated.reference} cancelled and its table released.`,
        status === 'approved' ? 'success' : 'info',
      );
    } catch (error) {
      notify(error.message, 'error');
    }
  };

  const remove = async (reservation) => {
    try {
      await api.delete(`/reservations/${reservation.id}`);
      notify(`${reservation.reference} deleted from the diary.`, 'info');
      list.reload();
    } catch (error) {
      notify(error.message, 'error');
    }
  };

  return (
    <div className="grid" style={{ gap: '1.25rem' }}>
      <div className="card tight">
        <div className="card-heading">
          <h3>Bookings</h3>
          <div className="btn-row">
            <button className={`tab${statusFilter === '' ? ' active' : ''}`} onClick={() => setStatusFilter('')}>
              all
            </button>
            {STATUSES.map((status) => (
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
          <select
            className="select auto"
            aria-label="Filter by booking type"
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value)}
          >
            <option value="">any type</option>
            {TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
          <button className="btn small ghost" onClick={list.reload}>
            Refresh
          </button>
        </div>
        <p className="small muted">
          Cancelling releases the table, so another customer can take that slot; the diary is re-read from
          the database either way.
        </p>
      </div>

      <section className="card">
        <AsyncState
          loading={list.loading}
          error={list.error}
          onRetry={list.reload}
          empty={reservations.length === 0}
          loadingLabel="Loading the diary…"
          errorLabel="The bookings could not be loaded."
          emptyText="No bookings match this filter."
        >
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Customer</th>
                  <th>When</th>
                  <th>Type / guests</th>
                  <th>Table</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {reservations.map((reservation) => (
                  <tr key={reservation.id}>
                    <td>
                      <strong>{reservation.reference}</strong>
                      <div className="small muted">{formatDate(reservation.createdAt)}</div>
                    </td>
                    <td>
                      {reservation.customerName}
                      <div className="small muted">{reservation.email}</div>
                      <div className="small muted">{reservation.phone}</div>
                    </td>
                    <td>
                      {reservation.date}
                      <div className="small muted">
                        {reservation.time}
                        {reservation.endTime ? `–${reservation.endTime}` : ''}
                      </div>
                    </td>
                    <td>
                      {reservation.type}
                      <div className="small muted">{pluralise(reservation.guests, 'guest')}</div>
                      {reservation.occasion && <div className="small muted">{reservation.occasion}</div>}
                      {reservation.requirements && (
                        <div className="small muted">“{reservation.requirements}”</div>
                      )}
                    </td>
                    <td>
                      {reservation.tableLabel || '—'}
                      <div className="small muted">
                        {reservation.tableId ? `#${reservation.tableId}` : 'not assigned'}
                      </div>
                    </td>
                    <td>
                      <StatusBadge status={reservation.status} />
                    </td>
                    <td>
                      <div className="btn-row">
                        <button
                          className="btn small"
                          disabled={reservation.status !== 'pending'}
                          onClick={() => setStatus(reservation, 'approved')}
                        >
                          Approve
                        </button>
                        {reservation.status === 'approved' ? (
                          <button
                            className="btn small"
                            onClick={() => setStatus(reservation, 'completed')}
                            title="Mark the meal as served"
                          >
                            Complete
                          </button>
                        ) : (
                          <button
                            className="btn small danger"
                            disabled={reservation.status === 'cancelled'}
                            onClick={() => setStatus(reservation, 'cancelled')}
                          >
                            Cancel
                          </button>
                        )}
                        <button className="btn small ghost" onClick={() => remove(reservation)}>
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted" style={{ marginTop: '0.75rem' }}>
            {list.data?.total ?? reservations.length} booking(s) match this filter.
          </p>
        </AsyncState>
      </section>
    </div>
  );
}
