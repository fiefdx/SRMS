/**
 * The three states every server-backed screen must show, in one place:
 * loading, failed (with a retry), and empty. Without it each page invents its own wording, and a
 * failed request silently looks like "no data", which is the worst possible feedback to a user.
 */
export function Loading({ label = 'Loading…' }) {
  return (
    <div className="empty" role="status" aria-live="polite">
      {label}
    </div>
  );
}

export function ErrorState({ error, onRetry, label }) {
  if (!error) return null;
  return (
    <div className="banner error" role="alert">
      <div>
        <strong>{label ?? 'This did not load.'}</strong>
        <div className="small">{error.message}</div>
        {error.code && (
          <div className="small muted">
            code: {error.code}
            {error.status ? ` · HTTP ${error.status}` : ''}
          </div>
        )}
      </div>
      {onRetry && (
        <button className="btn small" type="button" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function EmptyState({ children }) {
  return <div className="empty">{children}</div>;
}

/**
 * Wraps a section in the three states so a page reads top to bottom:
 *   <AsyncState loading={loading} error={error} onRetry={reload} empty={rows.length === 0} emptyText="Nothing yet.">
 *     <Table rows={rows} />
 *   </AsyncState>
 */
export default function AsyncState({
  loading = false,
  error = null,
  onRetry,
  empty = false,
  emptyText = 'Nothing to show yet.',
  loadingLabel = 'Loading…',
  errorLabel,
  children,
}) {
  if (loading) return <Loading label={loadingLabel} />;
  if (error) return <ErrorState error={error} onRetry={onRetry} label={errorLabel} />;
  if (empty) return <EmptyState>{emptyText}</EmptyState>;
  return children;
}
