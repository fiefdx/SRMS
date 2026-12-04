import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppContext } from './appStore';
import usePersistentState from '../hooks/usePersistentState';
import api, { readToken, saveToken, UNAUTHORIZED_EVENT } from '../services/api';
import { toAccount, toMenuItem, toMenuRequest } from '../services/adapters';
import { TABLES } from '../data/menuData';
import { SEED_ORDERS, SEED_RESERVATIONS, SEED_FEEDBACK } from '../data/seedData';
import { calcTotals, makeId, nextNumber } from '../utils/helpers';

/**
 * Application store.
 *
 * Every mutation is exposed as a named function and components never touch the arrays directly, so
 * the data source can change underneath them. That is what the final integration is doing: auth now
 * talks to the Express API (the token is the only thing kept in the browser), and the remaining
 * collections move to the API one feature at a time — they still use usePersistentState until then.
 */

/** Identifies a signed-out visitor so "My orders" only lists what this browser actually placed. */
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
  const [orders, setOrders] = usePersistentState('orders', SEED_ORDERS);
  const [reservations, setReservations] = usePersistentState('reservations', SEED_RESERVATIONS);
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

  /* ----------------------------------------------------------------- orders */

  const placeOrder = useCallback(
    (checkoutForm) => {
      const totals = calcTotals(cart, checkoutForm.type);
      const order = {
        id: makeId('ORD', nextNumber(orders, 'ORD')),
        customerName: checkoutForm.name,
        email: checkoutForm.email,
        phone: checkoutForm.phone,
        type: checkoutForm.type,
        address: checkoutForm.type === 'delivery' ? checkoutForm.address : '',
        pickupTime: checkoutForm.type === 'pickup' ? checkoutForm.pickupTime : '',
        notes: checkoutForm.notes,
        items: cart,
        ...totals,
        status: 'pending',
        createdAt: new Date().toISOString(),
        placedBy: user?.id ?? guestSessionId,
      };
      setOrders((prev) => [order, ...prev]);
      setCart([]);
      return order;
    },
    [cart, orders, setOrders, setCart, user, guestSessionId],
  );

  const updateOrderStatus = useCallback(
    (id, status) => {
      setOrders((prev) => prev.map((order) => (order.id === id ? { ...order, status } : order)));
    },
    [setOrders],
  );

  const cancelOrder = useCallback(
    (id) => {
      setOrders((prev) =>
        prev.map((order) => (order.id === id ? { ...order, status: 'cancelled' } : order)),
      );
    },
    [setOrders],
  );

  /* ---------------------------------------------------------- reservations */

  /**
   * Client-side double-booking guard (the same rule will be enforced server-side in Assignment 2).
   * A table is free when its seats fit the party and it is not already booked for that date+time.
   */
  const findAvailableTable = useCallback(
    (date, time, guests) => {
      const bookedTableIds = new Set(
        reservations
          .filter((r) => r.date === date && r.time === time && r.status !== 'cancelled')
          .map((r) => r.tableId),
      );
      return (
        TABLES.find((table) => table.seats >= guests && !bookedTableIds.has(table.id)) ?? null
      );
    },
    [reservations],
  );

  const createReservation = useCallback(
    (form) => {
      const table = findAvailableTable(form.date, form.time, form.guests);
      if (!table) {
        return { ok: false, error: 'No table is free for that date and time. Please pick another slot.' };
      }
      const reservation = {
        id: makeId('RES', nextNumber(reservations, 'RES') + 1),
        customerName: form.name,
        email: form.email,
        phone: form.phone,
        date: form.date,
        time: form.time,
        guests: form.guests,
        type: form.type,
        requirements: form.requirements,
        tableId: table.id,
        status: 'pending',
        createdAt: new Date().toISOString(),
        placedBy: user?.id ?? guestSessionId,
      };
      setReservations((prev) => [reservation, ...prev]);
      return { ok: true, reservation };
    },
    [findAvailableTable, reservations, setReservations, user, guestSessionId],
  );

  const updateReservationStatus = useCallback(
    (id, status) => {
      setReservations((prev) =>
        prev.map((reservation) => (reservation.id === id ? { ...reservation, status } : reservation)),
      );
    },
    [setReservations],
  );

  const deleteReservation = useCallback(
    (id) => setReservations((prev) => prev.filter((r) => r.id !== id)),
    [setReservations],
  );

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

  /* --------------------------------------------------------------- feedback */

  const addFeedback = useCallback(
    (entry) => {
      setFeedback((prev) => [
        { ...entry, id: `fb-${Date.now()}`, createdAt: new Date().toISOString() },
        ...prev,
      ]);
    },
    [setFeedback],
  );

  /* ------------------------------------------------- customer-scoped selectors */

  /**
   * Signed-in customers see records linked to their account; signed-out visitors see only the records
   * created by this browser session, so "My orders" never shows somebody else's history. The admin
   * pages keep using the full collections.
   */
  const myOrders = useMemo(
    () =>
      user
        ? orders.filter((o) => o.placedBy === user.id || o.email === user.email)
        : orders.filter((o) => o.placedBy === guestSessionId),
    [orders, user, guestSessionId],
  );

  const myReservations = useMemo(
    () =>
      user
        ? reservations.filter((r) => r.placedBy === user.id || r.email === user.email)
        : reservations.filter((r) => r.placedBy === guestSessionId),
    [reservations, user, guestSessionId],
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
      reservations,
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
      findAvailableTable,
      createReservation,
      updateReservationStatus,
      deleteReservation,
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
      cart, cartCount, cartTotals, orders, reservations, myOrders, myReservations,
      guestSessionId, feedback, user, authLoading, preferences,
      notifications, assistantOpen, openAssistant, closeAssistant, toggleAssistant,
      addToCart, removeFromCart, updateQuantity, clearCart, placeOrder,
      updateOrderStatus, cancelOrder, findAvailableTable, createReservation, updateReservationStatus,
      deleteReservation, saveMenuItem, deleteMenuItem, toggleAvailability,
      signIn, signUp, signOut, updateProfile, toggleFavourite, setDietaryPreferences, addFeedback,
      notify, dismissNotification,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
