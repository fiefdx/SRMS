import { useCallback, useEffect, useState } from 'react';
import api, { CONNECTION_EVENT } from '../services/api';

/**
 * One line at the top of the screen when the API cannot be reached at all.
 *
 * Each screen already reports its own failure, but twenty error boxes cannot answer the question the
 * customer is actually asking: is the restaurant out of data, or is the server not running? This says it
 * once, and "Check again" asks the server directly rather than reloading the whole page and losing what
 * was typed.
 *
 * It only claims reachability, nothing more: a 500 clears the banner, because the process is clearly
 * alive and the real error is on the screen underneath.
 */
export default function ConnectionBanner() {
  const [reachable, setReachable] = useState(true);
  const [dismissed, setDismissed] = useState(false);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const onUpdate = (event) => {
      setReachable(event.detail.reachable);
      // Re-armed after a drop: someone who dismissed it during an outage still wants to know about the
      // next one, and the recovery itself is worth a line ("back") before it disappears.
      if (!event.detail.reachable) setDismissed(false);
    };
    window.addEventListener(CONNECTION_EVENT, onUpdate);
    return () => window.removeEventListener(CONNECTION_EVENT, onUpdate);
  }, []);

  const recheck = useCallback(async () => {
    setChecking(true);
    try {
      await api.get('/health', { auth: false });
      setReachable(true);
    } catch {
      setReachable(false);
    } finally {
      setChecking(false);
    }
  }, []);

  if (reachable || dismissed) return null;

  return (
    <div className="connection-banner" role="alert">
      <span>
        <strong>The server is not reachable.</strong> Pages that read from the database cannot load — start
        the API with <code>npm run dev</code> in <code>server/</code>.
      </span>
      <button className="btn small" type="button" onClick={recheck} disabled={checking}>
        {checking ? 'Checking…' : 'Check again'}
      </button>
      <button className="banner-dismiss" type="button" onClick={() => setDismissed(true)} aria-label="Dismiss">
        ✕
      </button>
    </div>
  );
}
