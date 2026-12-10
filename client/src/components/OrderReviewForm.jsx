import { useState } from 'react';
import { useApp } from '../hooks/useApp';

const RATINGS = [1, 2, 3, 4, 5];

/**
 * Writes the one review an order is allowed to have.
 *
 * The store decides which endpoint receives it: `/orders/:id/feedback` when an account is attached to the
 * order, `/orders/reference/:reference/feedback` with the order's email as proof when one is not. That is why
 * this form is identical for a signed-in customer and for a guest who found their order by reference — what
 * differs between them is the proof of ownership, not the interface. Hiding the button from guests (which an
 * earlier version did) hid a capability the API has always had.
 *
 * Server-side refusals — already reviewed, cancelled, email doesn't match — arrive in the same error envelope
 * every other form consumes, so they land on the field rather than in a generic banner.
 */
export default function OrderReviewForm({ order, onDone }) {
  const { addFeedback, notify } = useApp();
  const [draft, setDraft] = useState({ rating: 5, comment: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const change = (field, value) => {
    setDraft((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
  };

  const submit = async (event) => {
    event.preventDefault();
    const next = {};
    if (!draft.rating) next.rating = 'Choose a rating from 1 to 5.';
    if (draft.comment.trim().length < 10) next.comment = 'Please write at least 10 characters.';
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    try {
      await addFeedback(order, { rating: Number(draft.rating), comment: draft.comment.trim() });
      notify('Thanks! Your review is stored and feeds the admin feedback analysis.');
      onDone?.();
    } catch (problem) {
      setErrors(problem.fieldErrors ?? {});
      notify(problem.message, 'error');
      setSaving(false);
    }
  };

  return (
    <form className="card tight form" style={{ marginTop: '0.8rem' }} onSubmit={submit}>
      {order.userId === null && (
        <p className="small muted">
          Reviewing as a guest: this posts the order reference together with <strong>{order.email}</strong>, the
          address it was placed with — the only proof of ownership a guest has.
        </p>
      )}

      <div className="field">
        <label htmlFor={`rating-${order.id}`}>Rating</label>
        <select
          id={`rating-${order.id}`}
          className="select"
          value={draft.rating}
          onChange={(event) => change('rating', event.target.value)}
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
          onChange={(event) => change('comment', event.target.value)}
          placeholder="Food quality, delivery time, presentation…"
        />
        {errors.comment && <span className="error">{errors.comment}</span>}
      </div>

      <div className="btn-row">
        <button className="btn primary small" type="submit" disabled={saving}>
          {saving ? 'Sending…' : 'Submit feedback'}
        </button>
        {onDone && (
          <button className="btn ghost small" type="button" onClick={onDone}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
