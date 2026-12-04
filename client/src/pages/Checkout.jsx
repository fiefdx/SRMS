import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useApp } from '../hooks/useApp';
import CartList from '../components/CartList';
import FormField from '../components/FormField';
import { calcTotals, formatMoney, isValidEmail, isValidPhone } from '../utils/helpers';

/** The API names a couple of fields differently from this form; map its messages back onto the inputs. */
const API_FIELD_TO_FORM = {
  deliveryAddress: 'address',
  'contact.name': 'name',
  'contact.email': 'email',
  'contact.phone': 'phone',
  requestedTime: 'pickupTime',
};

const PAYMENT_OPTIONS = [
  { value: 'card', label: 'Card on delivery' },
  { value: 'cash', label: 'Cash on collection' },
  { value: 'online', label: 'Pay online (simulated)' },
];

const emptyForm = {
  name: '',
  email: '',
  phone: '',
  type: 'delivery',
  address: '',
  pickupTime: '19:00',
  payment: 'card',
  notes: '',
};

export default function Checkout() {
  const { cart, placeOrder, notify, user } = useApp();
  const navigate = useNavigate();

  /**
   * Contact details are derived from the account rather than copied into state: this page can be opened
   * (or refreshed) before GET /auth/me has answered, and a copy made at first render would stay empty.
   * `typed` holds only what the customer actually changed.
   */
  const [typed, setTyped] = useState({});
  const form = {
    ...emptyForm,
    name: user?.name ?? '',
    email: user?.email ?? '',
    phone: user?.phone ?? '',
    ...typed,
  };
  const [errors, setErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  const totals = calcTotals(cart, form.type);

  const handleChange = (id, value) => {
    setTyped((prev) => ({ ...prev, [id]: value }));
    // Clear the message for this field as soon as the customer edits it.
    setErrors((prev) => (prev[id] ? { ...prev, [id]: undefined } : prev));
  };

  /** Validation mirrors the rules we will enforce in the Assignment 2 backend. */
  function validate(values) {
    const next = {};

    // An account order takes its contact details from the account, so those inputs are not on screen
    // and are not validated here either - the API has them already.
    if (!user) {
      if (values.name.trim().length < 2) next.name = 'Please enter your full name.';
      if (!isValidEmail(values.email)) next.email = 'Please enter a valid email address.';
      if (!isValidPhone(values.phone)) next.phone = 'Please enter a valid phone number (7–20 digits).';
    }

    if (values.type === 'delivery' && values.address.trim().length < 6) {
      next.address = 'A delivery address of at least 6 characters is required.';
    }

    if (values.type === 'pickup') {
      if (!values.pickupTime) next.pickupTime = 'Choose a pickup time.';
      else {
        const minutes = Number(values.pickupTime.slice(0, 2)) * 60 + Number(values.pickupTime.slice(3, 5));
        if (minutes < 12 * 60 || minutes > 23 * 60 + 30) {
          next.pickupTime = 'Pickup is available between 12:00 and 23:30.';
        }
      }
    }

    if (cart.length === 0) next.cart = 'Your cart is empty — add at least one dish.';

    return next;
  }

  /**
   * Submitting is a POST /api/orders. The money is not in the request: the API prices the basket from the
   * menu, so what is shown after this call is the server's total, not a local estimate.
   */
  async function handleSubmit(event) {
    event.preventDefault();
    const nextErrors = validate(form);
    setErrors(nextErrors);

    if (Object.keys(nextErrors).length > 0) {
      notify('Please fix the highlighted fields.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const order = await placeOrder(form);
      notify(`Order ${order.reference} confirmed. Total ${formatMoney(order.total)}.`);
      navigate(`/order/${order.reference}`, { state: { order } });
    } catch (error) {
      // The API answers with field-level details; translate its names onto this form's inputs.
      const mapped = {};
      for (const [field, message] of Object.entries(error.fieldErrors ?? {})) {
        mapped[API_FIELD_TO_FORM[field] ?? field] = message;
      }
      setErrors(mapped);
      notify(error.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  if (cart.length === 0) {
    return (
      <div className="container page">
        <h1>Checkout</h1>
        <div className="banner error">Your cart is empty. Add dishes from the menu first.</div>
        <Link className="btn primary" to="/menu">Go to the menu</Link>
      </div>
    );
  }

  return (
    <div className="container page">
      <div className="page-header">
        <div>
          <h1>Checkout</h1>
          <p>Choose delivery or pickup, confirm your details and place the order. Payment is simulated.</p>
        </div>
        <Link to="/cart" className="small">← Back to cart</Link>
      </div>

      <div className="split">
        <form className="card form" onSubmit={handleSubmit} noValidate>
          {errors.cart && <div className="banner error">{errors.cart}</div>}

          {user ? (
            <div className="card tight">
              <h3>Ordering as {user.name}</h3>
              <p className="small muted">
                The API links this order to your account using the token in this browser, so the contact
                details below come from your account rather than from this form - typing something else
                here would not change the order.
              </p>
              <p className="small">
                {user.email}
                {user.phone ? ` · ${user.phone}` : ''}
              </p>
              <Link className="btn small ghost" to="/account">
                Edit my details
              </Link>
            </div>
          ) : (
            <>
              <div className="field-row">
                <FormField
                  id="name"
                  label="Full name"
                  value={form.name}
                  onChange={handleChange}
                  error={errors.name}
                  required
                  placeholder="Alex Lee"
                />
                <FormField
                  id="email"
                  label="Email"
                  type="email"
                  value={form.email}
                  onChange={handleChange}
                  error={errors.email}
                  required
                  placeholder="alex@example.com"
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
                  placeholder="07700 900123"
                />
              </div>
            </>
          )}

          <div className="field-row">
            <div className="field">
              <label htmlFor="type">Order type</label>
              <select
                id="type"
                className="select"
                value={form.type}
                onChange={(event) => handleChange('type', event.target.value)}
              >
                <option value="delivery">Delivery</option>
                <option value="pickup">Pickup</option>
              </select>
            </div>
          </div>

          {/* Conditional rendering: the address only matters for delivery. */}
          {form.type === 'delivery' ? (
            <FormField
              id="address"
              label="Delivery address"
              value={form.address}
              onChange={handleChange}
              error={errors.address}
              required
              placeholder="14 Maple Street, Apt 3"
            />
          ) : (
            <FormField
              id="pickupTime"
              label="Pickup time"
              type="time"
              value={form.pickupTime}
              onChange={handleChange}
              error={errors.pickupTime}
              hint="Kitchen is open 12:00 – 23:30 (closed Mondays)."
            />
          )}

          <div className="field">
            <label htmlFor="payment">Payment method (simulated)</label>
            <select
              id="payment"
              className="select"
              value={form.payment}
              onChange={(event) => handleChange('payment', event.target.value)}
            >
              {PAYMENT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <span className="small muted">
              No card details are collected — payment processing is out of scope for this project.
            </span>
          </div>

          <FormField
            id="notes"
            label="Notes for the kitchen"
            as="textarea"
            rows={3}
            value={form.notes}
            onChange={handleChange}
            placeholder="Allergies, buzzer number, extra napkins…"
          />

          <button className="btn primary" type="submit" disabled={submitting}>
            {submitting ? 'Placing order…' : `Place order · ${formatMoney(totals.total)}`}
          </button>
        </form>

        <aside className="card">
          <h3>Order summary</h3>
          <p className="small muted">
            Estimated from the menu prices in your browser. The API prices the basket itself when you
            place the order, so the confirmation shows the total that will actually be charged.
          </p>
          <CartList items={cart} compact />
          <div className="totals">
            <div className="row">
              <span className="muted">Subtotal</span>
              <span>{formatMoney(totals.subtotal)}</span>
            </div>
            <div className="row">
              <span className="muted">{form.type === 'delivery' ? 'Delivery fee' : 'Pickup'}</span>
              <span>{totals.deliveryFee > 0 ? formatMoney(totals.deliveryFee) : 'Free'}</span>
            </div>
            <div className="row">
              <span className="muted">Tax</span>
              <span>{formatMoney(totals.tax)}</span>
            </div>
            <div className="row grand">
              <span>Total</span>
              <span>{formatMoney(totals.total)}</span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
