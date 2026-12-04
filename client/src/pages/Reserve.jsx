import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../hooks/useApp';
import useApi from '../hooks/useApi';
import api from '../services/api';
import FormField from '../components/FormField';
import { addDaysISO, isValidEmail, isValidPhone, todayISODate } from '../utils/helpers';

/** The API names a few fields differently from this form; map its messages back onto the inputs. */
const API_FIELD_TO_FORM = {
  startTime: 'time',
  endTime: 'time',
  partySize: 'guests',
  'contact.name': 'name',
  'contact.email': 'email',
  'contact.phone': 'phone',
};

const DEFAULT_SLOT_MINUTES = 90;

const emptyForm = {
  name: '',
  email: '',
  phone: '',
  date: todayISODate(),
  time: '19:00',
  guests: 2,
  type: 'standard',
  occasion: '',
  requirements: '',
};

/** 12:00 → 21:30 in half-hour steps for a kitchen that serves 12:00–22:00. */
function slotsFor(hours, date) {
  if (!hours) return null;
  const weekday = new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long' });
  const entry = hours.find((row) => row.day === weekday);
  if (!entry || entry.open === null) return null;
  const step = 30;
  const last = Number(entry.close.slice(0, 2)) * 60 + Number(entry.close.slice(3, 5)) - step;
  const out = [];
  for (let m = Number(entry.open.slice(0, 2)) * 60 + Number(entry.open.slice(3, 5)); m <= last; m += step) {
    out.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  }
  return { open: entry.open, close: entry.close, slots: out };
}

function addMinutes(time, minutes) {
  const total = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + minutes;
  return `${String(Math.floor((total % 1440) / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export default function Reserve() {
  const { createReservation, notify, user } = useApp();
  const navigate = useNavigate();

  const [typed, setTyped] = useState({});
  const form = { ...emptyForm, name: user?.name ?? '', email: user?.email ?? '', ...typed };

  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  /* Which day the kitchen serves — read from the API, not hardcoded in this file. */
  const { data: meta } = useApi(({ signal }) => api.get('/restaurant', { signal }), []);
  const service = useMemo(() => slotsFor(meta?.restaurant?.openingHours, form.date), [meta, form.date]);
  const maxParty = meta?.restaurant?.maxPartySize ?? 12;
  const bookingTypes = meta?.restaurant?.reservationTypes ?? ['standard'];

  /* The slot the availability check should look at, debounced so typing does not spam the API. */
  const endTime = useMemo(() => {
    const raw = addMinutes(form.time, DEFAULT_SLOT_MINUTES);
    return service && raw > service.close ? service.close : raw;
  }, [form.time, service]);

  const [probe, setProbe] = useState(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      setProbe({ date: form.date, startTime: form.time, endTime, partySize: Number(form.guests) || 1 });
    }, 350);
    return () => clearTimeout(timer);
  }, [form.date, form.time, endTime, form.guests]);

  const availability = useApi(
    ({ signal }) => api.get('/reservations/availability', { query: probe, signal }),
    [probe],
    { enabled: Boolean(probe && service) },
  );

  const freeTables = availability.data?.tables ?? [];

  const handleChange = (id, value) => {
    setTyped((prev) => ({ ...prev, [id]: value }));
    setErrors((prev) => {
      const next = { ...prev };
      delete next[id];
      delete next.availability;
      return next;
    });
  };

  function validate(values) {
    const next = {};
    if (!values.name.trim()) next.name = 'Please enter the name for the booking.';
    if (!values.email) next.email = 'Please enter an email address.';
    else if (!isValidEmail(values.email)) next.email = 'Please enter a valid email address.';
    if (!values.phone && !user) next.phone = 'Please leave a number we can reach you on.';
    else if (values.phone && !isValidPhone(values.phone)) next.phone = 'Please enter a valid phone number.';

    if (!values.date) next.date = 'Choose a date.';
    else if (values.date < todayISODate()) next.date = 'Bookings must be for today or a future date.';

    const guests = Number(values.guests);
    if (!Number.isInteger(guests) || guests < 1) next.guests = 'At least 1 guest.';
    else if (guests > maxParty) next.guests = `For parties over ${maxParty}, please contact us directly.`;

    if (service && !service.slots.includes(values.time)) {
      next.time = `${service.open}–${service.close} on that day.`;
    }
    if (values.type !== 'standard' && values.occasion.trim().length < 3) {
      next.occasion = 'Tell us what the celebration is.';
    }
    return next;
  }

  /**
   * POST /api/reservations. The client never picks a table: it asks for a slot and a party size, and the
   * API assigns a table under a row lock, so two people cannot be given the same one.
   */
  async function handleSubmit(event) {
    event.preventDefault();
    const nextErrors = validate(form);
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      notify('Please fix the highlighted fields.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const reservation = await createReservation({
        ...form,
        guests: Number(form.guests),
        endTime,
        closingTime: service?.close,
      });
      notify(
        `Reservation ${reservation.reference} received for ${reservation.date} at ${reservation.time}${
          reservation.tableLabel ? ` (table ${reservation.tableLabel})` : ''
        }. The restaurant will confirm it.`,
      );
      navigate('/reservations');
    } catch (error) {
      const mapped = {};
      for (const [field, message] of Object.entries(error.fieldErrors ?? {})) {
        mapped[API_FIELD_TO_FORM[field] ?? field] = message;
      }
      setErrors({ ...mapped, ...(Object.keys(mapped).length ? {} : { availability: error.message }) });
      notify(error.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  const isEvent = form.type !== 'standard';

  return (
    <div className="container page">
      <div className="page-header">
        <div>
          <h1>Book a table or an event</h1>
          <p>
            Standard bookings, birthday parties and corporate gatherings. Availability and the table
            assignment are decided by the API against the live booking table, so the same table can never
            be sold twice for one slot.
          </p>
        </div>
      </div>

      <div className="split">
        <form className="card form" onSubmit={handleSubmit} noValidate>
          {errors.availability && <div className="banner error">{errors.availability}</div>}

          {user ? (
            <div className="card tight">
              <h3>Booking as {user.name}</h3>
              <p className="small muted">
                The API attaches this booking to your account from the token in this browser, so it turns
                up under “My reservations” and you can change it there.
              </p>
              <p className="small">{user.email}</p>
            </div>
          ) : (
            <>
              <div className="field-row">
                <FormField
                  id="name"
                  label="Name on the booking"
                  value={form.name}
                  onChange={handleChange}
                  error={errors.name}
                  required
                />
                <FormField
                  id="email"
                  label="Email"
                  type="email"
                  value={form.email}
                  onChange={handleChange}
                  error={errors.email}
                  required
                />
              </div>

              <div className="field-row">
                <FormField
                  id="phone"
                  label="Phone"
                  type="tel"
                  value={form.phone}
                  onChange={handleChange}
                  error={errors.phone}
                  required
                />
                <FormField
                  id="guests"
                  label="Guests"
                  type="number"
                  min="1"
                  max={String(maxParty)}
                  value={form.guests}
                  onChange={handleChange}
                  error={errors.guests}
                  required
                />
              </div>
            </>
          )}

          {user && (
            <div className="field-row">
              <FormField
                id="guests"
                label="Guests"
                type="number"
                min="1"
                max={String(maxParty)}
                value={form.guests}
                onChange={handleChange}
                error={errors.guests}
                required
              />
            </div>
          )}

          <div className="field-row">
            <FormField
              id="date"
              label="Date"
              type="date"
              value={form.date}
              onChange={handleChange}
              error={errors.date}
              min={todayISODate()}
              max={addDaysISO(60)}
              required
            />
            <FormField
              id="time"
              label="Time"
              as="select"
              options={
                service
                  ? service.slots.map((slot) => ({ value: slot, label: slot }))
                  : [{ value: form.time, label: 'Closed that day' }]
              }
              value={service ? form.time : ''}
              onChange={handleChange}
              error={errors.time}
              required
            />
          </div>

          <FormField
            id="type"
            label="Booking type"
            as="select"
            options={bookingTypes.map((value) => ({ value, label: value }))}
            value={form.type}
            onChange={handleChange}
            required
          />

          {/* Conditional rendering: event bookings collect extra requirements. */}
          {isEvent && (
            <>
              <FormField
                id="occasion"
                label="Occasion"
                value={form.occasion}
                onChange={handleChange}
                error={errors.occasion}
                placeholder="Dad's 60th, team dinner…"
                required
              />
              <FormField
                id="requirements"
                label="Event requirements"
                as="textarea"
                rows={4}
                value={form.requirements}
                onChange={handleChange}
                hint="Decorations, cake, microphone, dietary needs, menu pre-order…"
                placeholder="Birthday cake at 19:30, two vegetarian mains…"
              />
            </>
          )}

          <button className="btn primary" type="submit" disabled={submitting || !service}>
            {submitting ? 'Sending…' : 'Request reservation'}
          </button>
        </form>

        <aside className="card">
          <h3>Availability</h3>
          {!service && (
            <p className="banner error">
              We are closed on that day. The API decides this from the opening hours it serves, not from a
              copy baked into this page.
            </p>
          )}
          {service && availability.loading && <p className="small muted">Checking the table plan…</p>}
          {service && !availability.loading && availability.error && (
            <p className="banner error">{availability.error.message}</p>
          )}
          {service && !availability.loading && !availability.error && freeTables.length > 0 && (
            <>
              <p className="banner success">
                {freeTables.length} table(s) free for {form.guests} guest(s), {form.date} {form.time}–
                {endTime}.
              </p>
              <ul className="small muted">
                {freeTables.slice(0, 6).map((table) => (
                  <li key={table.id}>
                    {table.label} — {table.seats} seats{table.area ? ` · ${table.area}` : ''}
                  </li>
                ))}
              </ul>
              <p className="small muted">
                The table itself is assigned when you send the booking, not picked from this list.
              </p>
            </>
          )}
          {service && !availability.loading && !availability.error && freeTables.length === 0 && (
            <p className="banner error">
              No free table for {form.guests} guest(s) at {form.time}. Try another time or a smaller party.
            </p>
          )}

          <h3 style={{ marginTop: '1rem' }}>Opening hours</h3>
          <ul className="small muted">
            {(meta?.restaurant?.openingHours ?? []).map((hours) => (
              <li key={hours.day}>
                {hours.day}: {hours.open ? `${hours.open} – ${hours.close}` : 'closed'}
              </li>
            ))}
          </ul>
          <p className="small muted" style={{ marginTop: '0.75rem' }}>
            Bookings are requested here and approved by the restaurant; the largest party we take online is{' '}
            {maxParty}.
          </p>
        </aside>
      </div>
    </div>
  );
}
