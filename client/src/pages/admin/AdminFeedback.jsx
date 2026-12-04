import { useState } from 'react';
import { useApp } from '../../hooks/useApp';
import useApi from '../../hooks/useApi';
import api from '../../services/api';
import StatCard from '../../components/StatCard';
import AsyncState from '../../components/AsyncState';
import { formatDate } from '../../utils/helpers';

const SENTIMENTS = ['', 'positive', 'neutral', 'negative', 'not analysed'];

/**
 * Customer reviews, read from the database, plus the two AI moves the restaurant asked for:
 *
 *  - "Analyse the reviews" runs the sentiment pass over every comment that has not been labelled yet.
 *    The labelling is explainable: each result carries the words that decided it ("rating 2/5 and 2
 *    negative word(s)" with the matched words listed), so an owner can see why a review was called
 *    negative rather than being handed a magic number.
 *  - "Brief" writes a short summary. With OPENAI_API_KEY set the server asks the model; without one it
 *    composes the same summary from the counted facts, and `generatedBy` says which happened.
 */
export default function AdminFeedback() {
  const { notify } = useApp();
  const [filters, setFilters] = useState({ sentiment: '', rating: '' });
  const [busy, setBusy] = useState('');

  const query = {
    limit: 50,
    ...(filters.sentiment ? { sentiment: filters.sentiment } : {}),
    ...(filters.rating ? { rating: Number(filters.rating) } : {}),
  };

  const reviews = useApi(({ signal }) => api.get('/admin/feedback', { query, signal }), [
    filters.sentiment,
    filters.rating,
  ]);
  const stats = useApi(({ signal }) => api.get('/admin/feedback/stats', { signal }), []);
  const [briefProvider, setBriefProvider] = useState('local');
  const [brief, setBrief] = useState(null);
  const [briefError, setBriefError] = useState('');

  const runAnalyse = async () => {
    setBusy('analyse');
    try {
      const result = await api.post('/admin/feedback/analyze', { limit: 200 });
      notify(`${result.analysed} review(s) labelled by the sentiment pass.`);
      reviews.reload();
      stats.reload();
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setBusy('');
    }
  };

  const runBrief = async (provider) => {
    setBusy('brief');
    setBriefError('');
    try {
      setBrief(await api.get('/admin/feedback/summary', { query: { provider } }));
    } catch (error) {
      setBrief(null);
      setBriefError(error.message);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="grid" style={{ gap: '1.25rem' }}>
      <section className="grid grid-4">
        <StatCard label="Reviews" value={stats.data?.reviews ?? '—'} hint="every rating left on an order" />
        <StatCard
          label="Average rating"
          value={stats.data ? stats.data.averageRating.toFixed(1) : '—'}
          hint="out of 5"
        />
        <StatCard label="Positive" value={stats.data?.positive ?? '—'} hint="labelled by the sentiment pass" />
        <StatCard label="Negative" value={stats.data?.negative ?? '—'} hint="worth reading yourself" />
      </section>

      <section className="card">
        <div className="card-heading">
          <h3>Tools</h3>
          <span className="small muted">POST /api/admin/feedback/analyze · GET /api/admin/feedback/summary</span>
        </div>
        <div className="btn-row">
          <button className="btn primary small" onClick={runAnalyse} disabled={busy === 'analyse'}>
            {busy === 'analyse' ? 'Reading the reviews…' : 'Analyse unlabelled reviews'}
          </button>
          <select
            className="select auto"
            aria-label="Brief generator"
            value={briefProvider}
            onChange={(event) => setBriefProvider(event.target.value)}
          >
            <option value="local">Local rules</option>
            <option value="ai">Configured AI provider</option>
          </select>
          <button className="btn small" onClick={() => runBrief(briefProvider)} disabled={busy === 'brief'}>
            {busy === 'brief' ? 'Writing…' : 'Write a brief'}
          </button>
        </div>
        {brief && (
          <>
            <p style={{ marginTop: '0.8rem' }}>{brief.text}</p>
            <p className="small muted">
              generatedBy: {brief.generatedBy} · {brief.reviews} reviews · average{' '}
              {brief.averageRating.toFixed(1)}/5
            </p>
          </>
        )}
        {briefError && <p className="error" style={{ marginTop: '0.8rem' }}>{briefError}</p>}
        <p className="small muted" style={{ marginTop: '0.6rem' }}>
          With no OPENAI_API_KEY the server writes the brief itself from the counted facts; the label above
          says which of the two produced it.
        </p>
      </section>

      <section className="card">
        <div className="card-heading">
          <h3>Reviews</h3>
          <div className="btn-row">
            <select
              className="select auto"
              aria-label="Filter by sentiment"
              value={filters.sentiment}
              onChange={(event) => setFilters((prev) => ({ ...prev, sentiment: event.target.value }))}
            >
              {SENTIMENTS.map((value) => (
                <option key={value} value={value}>
                  {value === '' ? 'any sentiment' : value}
                </option>
              ))}
            </select>
            <select
              className="select auto"
              aria-label="Filter by rating"
              value={filters.rating}
              onChange={(event) => setFilters((prev) => ({ ...prev, rating: event.target.value }))}
            >
              <option value="">any rating</option>
              {[5, 4, 3, 2, 1].map((value) => (
                <option key={value} value={value}>
                  {value} star{value > 1 ? 's' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        <AsyncState
          loading={reviews.loading}
          error={reviews.error}
          onRetry={reviews.reload}
          empty={(reviews.data?.feedback ?? []).length === 0}
          loadingLabel="Loading the reviews…"
          errorLabel="The reviews could not be loaded."
          emptyText="No review matches that filter."
        >
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Rating</th>
                  <th>Comment</th>
                  <th>Sentiment</th>
                  <th className="right">When</th>
                </tr>
              </thead>
              <tbody>
                {(reviews.data?.feedback ?? []).map((review) => (
                  <tr key={review.id}>
                    <td>
                      {review.orderReference ?? `#${review.orderId}`}
                      <div className="small muted">{review.customerName}</div>
                    </td>
                    <td>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</td>
                    <td>{review.comment}</td>
                    <td>
                      {review.sentiment ? (
                        <span className={`chip ${review.sentiment === 'negative' ? 'danger' : 'accent'}`}>
                          {review.sentiment}
                        </span>
                      ) : (
                        <span className="chip">not analysed</span>
                      )}
                    </td>
                    <td className="right small muted">{formatDate(review.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted" style={{ marginTop: '0.6rem' }}>
            {reviews.data?.total ?? 0} review(s) in total, showing {reviews.data?.limit ?? 50}.
          </p>
        </AsyncState>
      </section>
    </div>
  );
}
