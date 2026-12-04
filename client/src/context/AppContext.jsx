import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppContext } from './appStore';
import usePersistentState from '../hooks/usePersistentState';
import api, { readToken, saveToken, UNAUTHORIZED_EVENT } from '../services/api';
import { toAccount, toFeedback, toMenuItem, toMenuRequest, toOrder, toReservation } from '../services/adapters';
import { TABLES } from '../data/menuData';
// Reservations and the local review mirror still seed from localStorage; orders do not (they come from
// the API), and neither does the menu. Both remaining seeds go away with their own integration step.
// The review mirror is the last thing still seeded locally; it moves to GET /admin/feedback with the
// admin screens.
import { SEED_FEEDBACK } from '../data/seedData';
import { calcTotals } from '../utils/helpers';

/**
 * Application store.
 *
 * Every mutation is exposed as a named function and components never touch the arrays directly, so
 * the data source can change underneath them. That is what the final integration is doing: auth now
 * talks to the Express API (the token is the only thing kept in the browser), and the remaining
 * collections move to the API one feature at a time — they still use usePersistentState until then.
 */

/** Identifies a signed-out visitor so "My orders" only lists what this browser actually placed. */
/**
 * Add minutes to a HH:MM string without crossing midnight, then clamp to the day's closing time when the
 * caller knows it: a booking at 22:00 on a night the kitchen shuts at 23:00 may run 90 minutes, but one at
 * 22:30 may not.
 */
function clampToServiceDay(startTime, minutes, closingTime) {
  const toMinutes = (value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
  const toTime = (total) =>
    `${String(Math.floor((total % 1440) / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  const raw = toMinutes(startTime) + minutes;
  const close = closingTime ? toMinutes(closingTime) : null;
  const end = close !== null && raw > close ? close : raw;
  // Never let the clamp produce an end that is not after the start (the API would reject it anyway).
  return end <= toMinutes(startTime) ? toTime(toMinutes(startTime) + 30) : toTime(end);
}

/** 'YYYY-MM-DD' in the browser's own calendar; the API wants a local date and time, not UTC. */
function localDate() {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function newGuestSessionId() {
  const random = Math.random().toString(36).slice(2, 8);
  return `guest-${Date.now().toString(36)}-${random}`;
}

export function AppProvider({ children }) {
  /* ---------------------------------------------------------------- menu (API) */

  /**
   * The menu is read from the API rather than from localStorage: an administrator's change has to be
   * visible to the next customer, and the prices that reach the checkout must be the server's prices.
   * This copy is unfiltered because the home page, the admin screens and the assistant all need it; the
   * menu page asks the server for its own filtered page (see pages/Menu.jsx).
   */
  const [menuItems, setMenuItems] = useState([]);
  const [menuLoading, setMenuLoading] = useState(true);
  const [menuError, setMenuError] = useState(null);
  const [menuAttempt, setMenuAttempt] = useState(0);

  // One read per mount (and per reloadMenu call): the full menu, sorted by category for the admin list.
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setMenuLoading(true);
    api
      .get('/menu', { query: { limit: 100, sort: 'category' }, signal: controller.signal })
      .then((payload) => {
        if (!active) return;
        setMenuItems((payload.items ?? []).map(toMenuItem));
        setMenuError(null);
      })
      .catch((error) => {
        if (!active || error.name === 'AbortError') return;
        setMenuError(error);
      })
      .finally(() => {
        if (active) setMenuLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [menuAttempt]);

  const reloadMenu = useCallback(() => setMenuAttempt((n) => n + 1), []);

  const [cart, setCart] = usePersistentState('cart', []);
  /* --------------------------------------------------------------- orders (API) */

  /**
   * Order history comes from the API: GET /orders already returns the right rows for the token it was
   * given - the account's own for a customer, everything for an administrator. A guest has no list
   * endpoint (there is nothing to scope it by), so the last order this browser placed or looked up is
   * kept locally and is reachable with the reference + email the API prints on the receipt.
   */
  const [orders, setOrders] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState(null);
  const [ordersAttempt, setOrdersAttempt] = useState(0);
  const [guestOrder, setGuestOrder] = usePersistentState('guestOrder', null);
  /* ---------------------------------------------------------- reservations (API) */

  /**
   * Bookings come from the API, scoped by the token: GET /reservations answers with your own rows for a
   * customer and with everything for an administrator. A guest booking is kept locally, because a booking
   * placed without an account has nothing to list it back from.
   */
  const [reservations, setReservations] = useState([]);
  const [reservationsLoading, setReservationsLoading] = useState(false);
  const [reservationsError, setReservationsError] = useState(null);
  const [reservationsAttempt, setReservationsAttempt] = useState(0);
  const [guestReservation, setGuestReservation] = usePersistentState('guestReservation', null);

  const [feedback, setFeedback] = usePersistentState('feedback', SEED_FEEDBACK);
  /* ---------------------------------------------------------------- auth (API) */

  /**
   * The account is never read from localStorage: it is fetched from /auth/me with the stored token.
   * That means a hand-edited localStorage entry cannot grant an admin role — the server decides, and
   * whatever it returns is the only `user` this app has.
   */
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(() => Boolean(readToken()));

  // Dietary preferences are a browser-level UX setting; favourites are stored on the account (API).
  const [preferences, setPreferences] = usePersistentState('preferences', { dietary: [] });

  /* ------------------------------------------------------------- favourites (API) */

  const [favouriteIds, setFavouriteIds] = useState([]);

  useEffect(() => {
    if (!user) {
      setFavouriteIds([]);
      return undefined;
    }
    let active = true;
    api
      .get('/users/me/favourites')
      .then((payload) => {
        if (active) setFavouriteIds((payload.favourites ?? []).map((item) => item.id));
      })
      .catch(() => {
        /* a failed favourites read is not worth an error screen; the stars just stay off */
      });
    return () => {
      active = false;
    };
  }, [user]);
  // Toast notifications are intentionally ephemeral, so they use plain useState.
  const [notifications, setNotifications] = useState([]);

  // UI state: the pop-up AI assistant window (opened from the floating button or a page CTA).
  const [assistantOpen, setAssistantOpen] = useState(false);
  const openAssistant = useCallback(() => setAssistantOpen(true), []);
  const closeAssistant = useCallback(() => setAssistantOpen(false), []);
  const toggleAssistant = useCallback(() => setAssistantOpen((prev) => !prev), []);

  // Guest identity for signed-out ordering. Persisted so a refresh keeps the same visitor id.
  const [storedGuestSession, setGuestSession] = usePersistentState('guestSession', null);
  const guestSessionId = useMemo(
    () => storedGuestSession ?? newGuestSessionId(),
    [storedGuestSession],
  );
  useEffect(() => {
    if (storedGuestSession === null) setGuestSession(guestSessionId);
  }, [storedGuestSession, guestSessionId, setGuestSession]);

  /* ----------------------------------------------------------------- helpers */

  // Restore a session on first load. No token -> stay a guest; invalid token -> forget it silently.
  useEffect(() => {
    if (!readToken()) return undefined;
    let active = true;
    api
      .get('/auth/me')
      .then((payload) => {
        if (active) setUser(toAccount(payload.user));
      })
      .catch(() => {
        if (!active) return;
        saveToken(null);
        setUser(null);
      })
      .finally(() => {
        if (active) setAuthLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // services/api.js fires this when the server answers 401: one place to drop a dead session.
  useEffect(() => {
    const onUnauthorized = () => {
      setUser(null);
      notify('Your session expired. Please sign in again.', 'info');
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const notify = useCallback((message, tone = 'success') => {
    const id = `note-${Date.now()}-${Math.round(Math.random() * 1000)}`;
    setNotifications((prev) => [...prev, { id, message, tone }]);
  }, []);

  const dismissNotification = useCallback(
    (id) => setNotifications((prev) => prev.filter((note) => note.id !== id)),
    [],
  );

  /* ------------------------------------------------------------------- cart */

  const addToCart = useCallback(
    (item, quantity = 1) => {
      setCart((prev) => {
        const existing = prev.find((line) => line.id === item.id);
        if (existing) {
          return prev.map((line) =>
            line.id === item.id ? { ...line, quantity: line.quantity + quantity } : line,
          );
        }
        return [...prev, { id: item.id, name: item.name, price: item.price, quantity }];
      });
    },
    [setCart],
  );

  const removeFromCart = useCallback((id) => {
    setCart((prev) => prev.filter((line) => line.id !== id));
  }, [setCart]);

  const updateQuantity = useCallback(
    (id, quantity) => {
      const safe = Math.max(0, Math.min(99, Number(quantity) || 0));
      setCart((prev) =>
        safe === 0
          ? prev.filter((line) => line.id !== id)
          : prev.map((line) => (line.id === id ? { ...line, quantity: safe } : line)),
      );
    },
    [setCart],
  );

  const clearCart = useCallback(() => setCart([]), [setCart]);

  const cartCount = useMemo(() => cart.reduce((sum, line) => sum + line.quantity, 0), [cart]);
  const cartTotals = useMemo(() => calcTotals(cart, 'delivery'), [cart]);

  /* --------------------------------------------------------------- orders */

  useEffect(() => {
    if (!user) {
      setOrders([]);
      return undefined;
    }
    const controller = new AbortController();
    let active = true;
    setOrdersLoading(true);
    api
      .get('/orders', { query: { limit: 50 }, signal: controller.signal })
      .then((payload) => {
        if (!active) return;
        setOrders((payload.orders ?? []).map(toOrder));
        setOrdersError(null);
      })
      .catch((error) => {
        if (!active || error.name === 'AbortError') return;
        setOrdersError(error);
      })
      .finally(() => {
        if (active) setOrdersLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [user, ordersAttempt]);

  const reloadOrders = useCallback(() => setOrdersAttempt((n) => n + 1), []);

  /**
   * The basket is sent as dish ids and quantities only. Subtotal, delivery fee, tax and total are
   * calculated by the API from the menu prices of that moment, so a tampered cart in devtools cannot
   * change what anybody pays (and an outdated local price is corrected here rather than argued about).
   */
  const placeOrder = useCallback(
    async (checkoutForm) => {
      const notes = checkoutForm.notes?.trim();
      const payload = {
        fulfilment: checkoutForm.type === 'pickup' ? 'pickup' : 'delivery',
        items: cart.map((line) => ({ menuItemId: line.id, quantity: line.quantity })),
        // A signed-in customer needs no contact block: the API fills it from the account.
        ...(user
          ? {}
          : { contact: { name: checkoutForm.name.trim(), email: checkoutForm.email.trim(), phone: checkoutForm.phone.trim() } }),
        ...(checkoutForm.type === 'delivery' ? { deliveryAddress: checkoutForm.address.trim() } : {}),
        ...(checkoutForm.type === 'pickup' && checkoutForm.pickupTime
          ? { requestedTime: `${localDate()} ${checkoutForm.pickupTime}` }
          : {}),
        ...(notes ? { notes } : {}),
      };

      const result = await api.post('/orders', payload);
      const order = toOrder(result.order);
      setCart([]);
      if (user) setOrders((prev) => [order, ...prev]);
      else setGuestOrder(order);
      return order;
    },
    [cart, setCart, setGuestOrder, user],
  );

  /** Guest lookup: the printed reference plus the email the order was placed with. */
  const findGuestOrder = useCallback(
    async (reference, email) => {
      const payload = await api.get(`/orders/reference/${encodeURIComponent(String(reference).trim())}`, {
        query: { email: email.trim() },
      });
      const order = toOrder(payload.order);
      setGuestOrder(order);
      return order;
    },
    [setGuestOrder],
  );

  /**
   * Account orders are cancelled by id; a guest order is cancelled through the reference route with the
   * email as proof of ownership. The API owns the rule about when cancelling is still possible, so this
   * function does not pre-check it - it surfaces whatever the server answers.
   */
  const cancelOrder = useCallback(
    async (order) => {
      const isGuestOrder = order.userId === null && !user;
      const result = isGuestOrder
        ? await api.patch(`/orders/reference/${order.reference}/status`, { email: order.email })
        : await api.patch(`/orders/${order.id}/status`, { status: 'cancelled' });
      const updated = toOrder(result.order);
      setOrders((prev) => prev.map((existing) => (existing.id === updated.id ? updated : existing)));
      if (guestOrder?.id === updated.id) setGuestOrder(updated);
      return updated;
    },
    [guestOrder, setGuestOrder, user],
  );

  /** Admin-only status change (pending -> preparing -> ready -> delivered). */
  const updateOrderStatus = useCallback(async (id, status) => {
    const result = await api.patch(`/orders/${id}/status`, { status });
    const updated = toOrder(result.order);
    setOrders((prev) => prev.map((existing) => (existing.id === updated.id ? updated : existing)));
    return updated;
  }, []);

  /* ----------------------------------------------------- reservations (API) */

  useEffect(() => {
    if (!user) {
      setReservations([]);
      return undefined;
    }
    const controller = new AbortController();
    let active = true;
    setReservationsLoading(true);
    api
      .get('/reservations', { query: { limit: 50, order: 'desc' }, signal: controller.signal })
      .then((payload) => {
        if (!active) return;
        setReservations((payload.reservations ?? []).map(toReservation));
        setReservationsError(null);
      })
      .catch((error) => {
        if (!active || error.name === 'AbortError') return;
        setReservationsError(error);
      })
      .finally(() => {
        if (active) setReservationsLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [user, reservationsAttempt]);

  const reloadReservations = useCallback(() => setReservationsAttempt((n) => n + 1), []);

  /**
   * Availability is asked of the API rather than inferred from what this browser happens to have booked.
   * The server answers from the table plan plus every live booking, under a row lock, so two people
   * racing for the same table at the same second cannot both get it - which no amount of frontend code
   * could promise.
   */
  const findAvailableTables = useCallback(async ({ date, startTime, endTime, partySize, area }) => {
    const payload = await api.get('/reservations/availability', {
      query: { date, startTime, endTime, partySize, ...(area ? { area } : {}) },
    });
    return payload.tables ?? [];
  }, []);

  /**
   * Book. The table is not chosen here: the API picks one that fits the party, or refuses. `end` defaults
   * to 90 minutes after the start, clamped to whatever is left of that day's service.
   */
  const createReservation = useCallback(
    async (form) => {
      const startTime = form.time;
      const endTime = form.endTime ?? clampToServiceDay(startTime, 90, form.closingTime);
      const payload = {
        type: form.type,
        date: form.date,
        startTime,
        endTime,
        partySize: Number(form.guests),
        ...(form.tableId ? { tableId: form.tableId } : {}),
        ...(form.occasion ? { occasion: form.occasion } : {}),
        ...(form.requirements ? { requirements: form.requirements } : {}),
        ...(user
          ? {}
          : {
              contact: {
                name: form.name.trim(),
                email: form.email.trim(),
                phone: form.phone.trim(),
              },
            }),
      };

      const result = await api.post('/reservations', payload);
      const reservation = toReservation(result.reservation);
      if (user) setReservations((prev) => [reservation, ...prev]);
      else setGuestReservation(reservation);
      return reservation;
    },
    [setGuestReservation, user],
  );

  /** A customer may cancel their own booking; the API refuses once it is completed. */
  const updateReservationStatus = useCallback(async (id, status) => {
    const result = await api.patch(`/reservations/${id}/status`, { status });
    const updated = toReservation(result.reservation);
    setReservations((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    return updated;
  }, []);

  /** Move a booking to another date, time or party size - allowed while it is still pending. */
  const updateReservation = useCallback(async (id, changes) => {
    const result = await api.patch(`/reservations/${id}`, changes);
    const updated = toReservation(result.reservation);
    setReservations((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    return updated;
  }, []);

  /** Admin only - a customer cancelling is a status change, never a deletion. */
  const deleteReservation = useCallback(async (id) => {
    await api.delete(`/reservations/${id}`);
    setReservations((prev) => prev.filter((r) => r.id !== id));
  }, []);

  /**
   * A booking made without an account exists on the server but nothing links it to this browser, so it
   * cannot be listed back or changed - the API has no reference-plus-email proof for reservations the way
   * it has for orders. This only forgets the local copy; the restaurant still holds the booking.
   */
  const clearGuestReservation = useCallback(() => setGuestReservation(null), [setGuestReservation]);

  /* ---------------------------------------------------------- menu (admin, API) */

  const upsertMenuItem = useCallback((item) => {
    setMenuItems((prev) =>
      prev.some((existing) => existing.id === item.id)
        ? prev.map((existing) => (existing.id === item.id ? item : existing))
        : [item, ...prev],
    );
  }, []);

  /**
   * Create or update through the admin menu endpoints. The API answers with the row it stored, so the
   * list is updated with the server's values (id, rounded price, timestamps) and not with the draft.
   */
  const saveMenuItem = useCallback(
    async (draft) => {
      const payload = toMenuRequest(draft);
      const result = draft.id
        ? await api.patch(`/menu/${draft.id}`, payload)
        : await api.post('/menu', payload);
      const item = toMenuItem(result.item);
      upsertMenuItem(item);
      // Only one dish may be today's special, so claiming the slot changes other rows too.
      if (item.todaySpecial) reloadMenu();
      return item;
    },
    [reloadMenu, upsertMenuItem],
  );

  const deleteMenuItem = useCallback(async (id) => {
    await api.del(`/menu/${id}`);
    setMenuItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toggleAvailability = useCallback(
    async (id) => {
      const current = menuItems.find((item) => item.id === id);
      const result = await api.patch(`/menu/${id}`, { available: !current?.available });
      const item = toMenuItem(result.item);
      upsertMenuItem(item);
      return item;
    },
    [menuItems, upsertMenuItem],
  );

  /* ----------------------------------------------------------- account (demo) */

  /** Real login: bcrypt check on the server, JWT back, and that token is the only credential kept. */
  const signIn = useCallback(async ({ email, password }) => {
    const payload = await api.post('/auth/login', { email, password }, { auth: false });
    saveToken(payload.token);
    const account = toAccount(payload.user);
    setAuthLoading(false);
    setUser(account);
    return account;
  }, []);

  const signUp = useCallback(async ({ name, email, password }) => {
    const payload = await api.post('/auth/register', { name, email, password }, { auth: false });
    saveToken(payload.token);
    const account = toAccount(payload.user);
    setAuthLoading(false);
    setUser(account);
    return account;
  }, []);

  const signOut = useCallback(() => {
    saveToken(null);
    setUser(null);
  }, []);

  /** Profile edits go through PATCH /users/me, so the server validates them and returns the truth. */
  const updateProfile = useCallback(async (changes) => {
    const payload = await api.patch('/users/me', changes);
    const account = toAccount(payload.user);
    setUser(account);
    return account;
  }, []);

  /**
   * Saving a favourite is a PUT of the whole list to /users/me/favourites. The star flips straight
   * away (optimistic), then the server's list replaces it; if the request fails the previous list is
   * put back, so the screen never claims something is saved when it is not.
   */
  const toggleFavourite = useCallback(
    async (itemId) => {
      const previous = favouriteIds;
      const next = previous.includes(itemId) ? previous.filter((id) => id !== itemId) : [...previous, itemId];
      setFavouriteIds(next);
      try {
        const payload = await api.put('/users/me/favourites', { itemIds: next });
        setFavouriteIds((payload.favourites ?? []).map((item) => item.id));
      } catch (error) {
        setFavouriteIds(previous);
        throw error;
      }
    },
    [favouriteIds],
  );

  const setDietaryPreferences = useCallback(
    (dietary) => setPreferences((prev) => ({ ...prev, dietary })),
    [setPreferences],
  );

  /* ----------------------------------------------------------- feedback (API) */

  /**
   * A review belongs to an order, so it is posted to that order: /orders/:id/feedback for an account
   * order, or the reference route with the email as proof for a guest order. The API keeps one review per
   * order and leaves `sentiment` null - the admin AI pass fills that in.
   *
   * `feedback` (localStorage) is still mirrored here because the admin dashboard has not moved to
   * GET /admin/feedback yet; that changes in the admin-analytics step.
   */
  const addFeedback = useCallback(
    async (order, entry) => {
      const body = { rating: Number(entry.rating), comment: entry.comment };
      const isGuestOrder = order.userId === null && !user;
      const payload = isGuestOrder
        ? await api.post(`/orders/reference/${order.reference}/feedback`, { ...body, email: order.email })
        : await api.post(`/orders/${order.id}/feedback`, body);

      const saved = toFeedback({ ...payload.feedback, orderReference: order.reference });
      const withOrder = { ...saved, orderId: order.id };
      setOrders((prev) =>
        prev.map((existing) => (existing.id === order.id ? { ...existing, feedback: withOrder } : existing)),
      );
      if (guestOrder?.id === order.id) setGuestOrder({ ...guestOrder, feedback: withOrder });
      setFeedback((prev) => [withOrder, ...prev]);
      return withOrder;
    },
    [guestOrder, setFeedback, setGuestOrder, user],
  );

  /* ------------------------------------------------- customer-scoped selectors */

  /**
   * Signed-in customers see records linked to their account; signed-out visitors see only the records
   * created by this browser session, so "My orders" never shows somebody else's history. The admin
   * pages keep using the full collections.
   */
  /**
   * The API already scopes GET /orders to the token, so a signed-in customer's list needs no filtering
   * here at all - which is the point: the scoping is not something the browser gets to decide.
   * A guest sees the one order this browser placed or looked up.
   */
  const myOrders = useMemo(
    () => (user ? orders : guestOrder ? [guestOrder] : []),
    [orders, user, guestOrder],
  );

  /** Same reasoning as myOrders: the scoping is the API's job, not the browser's. */
  const myReservations = useMemo(
    () => (user ? reservations : guestReservation ? [guestReservation] : []),
    [reservations, user, guestReservation],
  );

  const value = useMemo(
    () => ({
      menuItems,
      menuLoading,
      menuError,
      reloadMenu,
      favouriteIds,
      cart,
      cartCount,
      cartTotals,
      orders,
      ordersLoading,
      ordersError,
      reloadOrders,
      guestOrder,
      findGuestOrder,
      reservations,
      reservationsLoading,
      reservationsError,
      reloadReservations,
      guestReservation,
      myOrders,
      myReservations,
      guestSessionId,
      feedback,
      user,
      authLoading,
      preferences,
      notifications,
      assistantOpen,
      openAssistant,
      closeAssistant,
      toggleAssistant,
      tables: TABLES,
      addToCart,
      removeFromCart,
      updateQuantity,
      clearCart,
      placeOrder,
      updateOrderStatus,
      cancelOrder,
      findAvailableTables,
      createReservation,
      updateReservation,
      updateReservationStatus,
      deleteReservation,
      clearGuestReservation,
      saveMenuItem,
      deleteMenuItem,
      toggleAvailability,
      signIn,
      signUp,
      signOut,
      updateProfile,
      toggleFavourite,
      setDietaryPreferences,
      addFeedback,
      notify,
      dismissNotification,
    }),
    [
      menuItems, menuLoading, menuError, reloadMenu, favouriteIds,
      cart, cartCount, cartTotals,
      orders, ordersLoading, ordersError, reloadOrders, guestOrder, findGuestOrder,
      reservations, reservationsLoading, reservationsError, reloadReservations, guestReservation,
      myOrders, myReservations,
      guestSessionId, feedback, user, authLoading, preferences,
      notifications, assistantOpen, openAssistant, closeAssistant, toggleAssistant,
      addToCart, removeFromCart, updateQuantity, clearCart, placeOrder,
      updateOrderStatus, cancelOrder, findAvailableTables, createReservation, updateReservation,
      updateReservationStatus, deleteReservation, clearGuestReservation,
      saveMenuItem, deleteMenuItem, toggleAvailability,
      signIn, signUp, signOut, updateProfile, toggleFavourite, setDietaryPreferences, addFeedback,
      notify, dismissNotification,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
