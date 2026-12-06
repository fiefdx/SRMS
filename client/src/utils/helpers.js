/**
 * Small shared helpers. Kept framework free so they can be unit tested later.
 */

export const TAX_RATE = 0.09;
export const DELIVERY_FEE = 3.5;
export const FREE_DELIVERY_FROM = 40;

export function formatMoney(value) {
  return `$${Number(value || 0).toFixed(2)}`;
}

/** Simple readable id, e.g. makeId('ORD', 1045) -> 'ORD-1045' */
export function makeId(prefix, number) {
  return `${prefix}-${number}`;
}

export function nextNumber(records, prefix) {
  const highest = records.reduce((max, record) => {
    const n = Number(String(record.id).replace(`${prefix}-`, ''));
    return Number.isFinite(n) && n > max ? n : max;
  }, 1000);
  return highest + 1;
}

export function cartLineTotal(item) {
  return item.price * item.quantity;
}

/** Order totals are derived in one place so cart, checkout and admin all agree. */
export function calcTotals(items, type = 'delivery') {
  const subtotal = items.reduce((sum, item) => sum + cartLineTotal(item), 0);
  const deliveryFee =
    type === 'delivery' && subtotal > 0 && subtotal < FREE_DELIVERY_FROM ? DELIVERY_FEE : 0;
  const tax = subtotal * TAX_RATE;
  return {
    subtotal,
    deliveryFee,
    tax,
    total: subtotal + deliveryFee + tax,
  };
}

export function formatDate(dateValue) {
  if (!dateValue) return '';
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return String(dateValue);
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(dateValue) {
  if (!dateValue) return '';
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return String(dateValue);
  return `${formatDate(dateValue)} · ${date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

/**
 * A calendar date as the *customer* experiences it, not as UTC sees it.
 *
 * `toISOString().slice(0, 10)` is the wrong way to get today's date: it converts to UTC first, so in any
 * timezone behind UTC the answer changes at midnight UTC rather than at midnight locally. After 20:00 local
 * on such a machine "today" is tomorrow - which is exactly when people book dinner. The booking form uses
 * this for its default date, its `min` and its "must be today or later" rule, so the evening customer was
 * being told tonight was in the past.
 */
export function localISODate(value = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

export function todayISODate() {
  return localISODate();
}

export function addDaysISO(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return localISODate(d);
}

export function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || '').trim());
}

export function isValidPhone(value) {
  return /^[0-9+\s()-]{7,20}$/.test(String(value || '').trim());
}

export function pluralise(count, singular, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

/**
 * Shortens long copy to a fixed reading length and marks the cut with an ellipsis, so cards keep a
 * uniform height instead of stretching to the longest description.
 */
export function truncate(text, maxLength = 96) {
  const value = String(text ?? '').trim();
  if (value.length <= maxLength) return value;
  const cut = value.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(' ');
  const safeEnd = lastSpace > maxLength * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${safeEnd.trimEnd()}…`;
}
