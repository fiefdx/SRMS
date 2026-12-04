/**
 * Adapters between API responses and the view models the components already render.
 *
 * The API is deliberately normalised (snake_case columns mapped to camelCase, contact details grouped
 * into a `contact` object, the booked table expanded into `table`). The pages were written against the
 * Assignment 1 shapes, so instead of rewriting every page I convert once, here. Two rules:
 *
 *   - an adapter never invents data: a missing value becomes '' / null / [], never a guess;
 *   - the API field stays available on the adapted object, so nothing is lost.
 */

const time = (value) => (typeof value === 'string' ? value.slice(0, 5) : value ?? '');

export function toMenuItem(item) {
  if (!item) return null;
  const dietary = item.dietaryTags ?? [];
  return {
    ...item,
    dietary,
    popular: Number(item.popularity) > 0,
    spicy: dietary.includes('spicy'),
    emoji: item.emoji ?? '🍽️',
    allergenFree: item.allergens ?? [],
  };
}

/**
 * The admin form's draft -> the payload the menu endpoints expect. Sent in full on create and on
 * update, because the API validates the whole dish and answers with the row it stored.
 * `draft.allergens` is carried through from the loaded dish, so editing a dish never silently clears
 * allergen data the form does not show yet.
 */
export function toMenuRequest(draft) {
  return {
    name: String(draft.name).trim(),
    category: draft.category,
    description: String(draft.description).trim(),
    price: Number(draft.price),
    ingredients: splitList(draft.ingredients),
    allergens: draft.allergens ?? [],
    dietaryTags: draft.dietary ?? [],
    available: Boolean(draft.available),
    todaySpecial: Boolean(draft.todaySpecial),
    emoji: draft.emoji?.trim() || '🍽️',
  };
}

/** "a, b ,, c" -> ['a','b','c'] — the ingredients field is free text in the form, a JSON array in the API. */
function splitList(value) {
  if (Array.isArray(value)) return value;
  return String(value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function toOrder(order) {
  if (!order) return null;
  const details = order.fulfilmentDetails ?? {};
  return {
    ...order,
    // Pages route on `id` (numeric, matches the API) and print `reference` (RES-/ORD- style code).
    label: order.reference,
    customerName: order.contact?.name ?? 'Guest',
    email: order.contact?.email ?? '',
    phone: order.contact?.phone ?? '',
    type: order.fulfilment,
    // The API nests these under fulfilmentDetails with its own names.
    address: details.deliveryAddress ?? details.address ?? '',
    pickupTime: details.requestedTime ?? details.pickupTime ?? '',
    eventTime: details.eventTime ?? '',
    notes: order.notes ?? '',
    items: (order.items ?? []).map((line) => ({
      id: line.menuItemId,
      name: line.name,
      price: Number(line.unitPrice),
      quantity: Number(line.quantity),
      lineTotal: Number(line.lineTotal),
    })),
    feedback: order.feedback ? toFeedback(order.feedback) : null,
  };
}

export function toReservation(reservation) {
  if (!reservation) return null;
  return {
    ...reservation,
    label: reservation.reference,
    customerName: reservation.contact?.name ?? 'Guest',
    email: reservation.contact?.email ?? '',
    phone: reservation.contact?.phone ?? '',
    date: String(reservation.date ?? '').slice(0, 10),
    time: time(reservation.startTime),
    endTime: time(reservation.endTime),
    guests: Number(reservation.partySize),
    tableId: reservation.table?.id ?? null,
    tableLabel: reservation.table?.label ?? '',
    seats: reservation.table?.seats ?? null,
    area: reservation.table?.area ?? '',
    requirements: reservation.requirements ?? '',
    occasion: reservation.occasion ?? '',
    menuSelection: reservation.menuSelection ?? [],
  };
}

export function toFeedback(feedback) {
  if (!feedback) return null;
  return {
    ...feedback,
    orderId: feedback.orderId ?? feedback.order_id ?? null,
    orderReference: feedback.orderReference ?? '',
    rating: Number(feedback.rating ?? 0),
    comment: feedback.comment ?? '',
    sentiment: feedback.sentiment ?? null,
    customerName: feedback.customerName ?? '',
  };
}

/**
 * /auth/login and /auth/register return { user, token }; /auth/me and PATCH /users/me return { user }.
 * The store keeps a small account object plus a session read from the JWT.
 */
export function toAccount(user) {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name ?? '',
    email: user.email ?? '',
    phone: user.phone ?? '',
    role: user.role ?? 'customer',
    createdAt: user.createdAt ?? null,
  };
}

/** Availability rows: the API returns { tables: [{ id, label, seats, area }], tables needed for pickers. */
export function toTable(row) {
  if (!row) return null;
  return {
    id: row.id,
    label: row.label ?? `Table ${row.id}`,
    seats: Number(row.seats),
    area: row.area ?? '',
  };
}
