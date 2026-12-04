import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Data fetching for one read-only call, with the three states every page must handle:
 * `loading`, `error` (an ApiError with a human message) and `data`.
 *
 *   const { data, loading, error, reload } = useApi(
 *     ({ signal }) => api.get('/orders', { signal }).then((r) => r.orders.map(toOrder)),
 *     [],
 *   );
 *
 * Notes:
 *  - the request is aborted when the component unmounts or the inputs change, so a slow response can
 *    never overwrite a newer one or set state on an unmounted component;
 *  - `reload()` re-runs it, which is what the "Try again" button calls;
 *  - this hook is for reads. Writes go through the store, which then reloads what changed.
 */
export default function useApi(loader, deps = [], { enabled = true, initial = null } = {}) {
  const [data, setData] = useState(initial);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  // Held in a ref so an inline arrow function from the page does not restart the request every render.
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    let active = true;
    setLoading(true);

    loaderRef
      .current({ signal: controller.signal })
      .then((result) => {
        if (!active) return;
        setData(result);
        setError(null);
      })
      .catch((err) => {
        if (!active || err?.name === 'AbortError') return;
        setError(err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, enabled, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  return { data, loading, error, reload, setData };
}
