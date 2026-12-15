'use client';

import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
// The /pure entry loads Stripe.js only when loadStripe() is called (Stripe mode), never on import.
import { loadStripe } from '@stripe/stripe-js/pure';
import type { Stripe } from '@stripe/stripe-js';
import { FormEvent, useMemo, useState } from 'react';
import { Locale, t } from '@/lib/i18n';
import { x } from '@/lib/i18n-extra';

const loaders = new Map<string, Promise<Stripe | null>>();
const stripeFor = (key: string) => {
  if (!loaders.has(key)) loaders.set(key, loadStripe(key));
  return loaders.get(key)!;
};

/**
 * Stripe's Payment Element: the card is typed into Stripe's iframe and goes
 * straight to Stripe. SafarHub only learns the outcome from the signed webhook;
 * `onConfirmed` just starts waiting for the booking to be confirmed.
 */
export function StripePayment(props: { locale: Locale; publishableKey: string; clientSecret: string; label: string; onConfirmed(): void }) {
  const stripe = useMemo(() => stripeFor(props.publishableKey), [props.publishableKey]);
  return (
    <Elements stripe={stripe} options={{ clientSecret: props.clientSecret, locale: props.locale, appearance: { theme: 'stripe', variables: { colorPrimary: '#a8461f', borderRadius: '10px' } } }}>
      <StripeForm {...props} />
    </Elements>
  );
}

function StripeForm({ locale, label, onConfirmed }: { locale: Locale; label: string; onConfirmed(): void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!stripe || !elements) return;
    setBusy(true);
    setError('');
    const { error: failure } = await stripe.confirmPayment({
      elements,
      redirect: 'if_required',
      confirmParams: { return_url: `${window.location.origin}/${locale}/account` },
    });
    setBusy(false);
    if (failure) {
      setError(failure.message ?? t(locale).error);
      return;
    }
    onConfirmed();
  }

  return (
    <form className="stack" onSubmit={submit}>
      <p className="small notice">{x(locale).stripe.secure}</p>
      {!stripe && <p className="muted small">{x(locale).stripe.loading}</p>}
      <PaymentElement />
      {error && <p className="alert" role="alert">{error}</p>}
      <button className="btn" type="submit" disabled={busy || !stripe}>{label}</button>
    </form>
  );
}
