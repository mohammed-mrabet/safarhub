import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';

export interface FakeIntent {
  id: string;
  object: 'payment_intent';
  amount: number;
  currency: string;
  status: string;
  client_secret: string;
  metadata: Record<string, string>;
  last_payment_error: null | { code: string; decline_code?: string };
  latest_charge: null | string;
}

/**
 * A small stand-in for the Stripe API (the parts SafarHub calls), so the real
 * Stripe SDK can be exercised without network access or an account.
 */
export async function startFakeStripe() {
  const intents = new Map<string, FakeIntent>();
  const refunds: { payment_intent: string; amount: number; idempotencyKey?: string }[] = [];
  const calls: string[] = [];
  const byKey = new Map<string, string>();
  let n = 0;
  let intentSeq = 0;
  let failNext = false;

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const form = new URLSearchParams(Buffer.concat(chunks).toString());
      const url = new URL(req.url!, 'http://x');
      calls.push(`${req.method} ${url.pathname}`);
      const send = (status: number, body: unknown) => res.writeHead(status, { 'Content-Type': 'application/json', 'Request-Id': `req_${++n}` }).end(JSON.stringify(body));
      if (req.headers.authorization !== 'Bearer sk_test_fake') return send(401, { error: { type: 'invalid_request_error', message: 'Invalid API key' } });
      if (failNext) {
        failNext = false;
        return send(400, { error: { type: 'invalid_request_error', message: 'Simulated failure' } });
      }
      const key = req.headers['idempotency-key'] as string | undefined;

      if (req.method === 'POST' && url.pathname === '/v1/payment_intents') {
        if (key && byKey.has(key)) return send(200, intents.get(byKey.get(key)!));
        const id = `pi_${++intentSeq}`;
        const metadata: Record<string, string> = {};
        for (const [k, v] of form) {
          const m = /^metadata\[(.+)\]$/.exec(k);
          if (m) metadata[m[1]] = v;
        }
        const intent: FakeIntent = {
          id, object: 'payment_intent', amount: Number(form.get('amount')), currency: form.get('currency')!, status: 'requires_payment_method',
          client_secret: `${id}_secret_abc`, metadata, last_payment_error: null, latest_charge: null,
        };
        intents.set(id, intent);
        if (key) byKey.set(key, id);
        return send(200, intent);
      }
      const m = /^\/v1\/payment_intents\/([^/]+)(\/cancel)?$/.exec(url.pathname);
      if (m) {
        const intent = intents.get(m[1]);
        if (!intent) return send(404, { error: { type: 'invalid_request_error', code: 'resource_missing' } });
        if (m[2]) {
          if (intent.status === 'succeeded') return send(400, { error: { type: 'invalid_request_error', code: 'payment_intent_unexpected_state' } });
          intent.status = 'canceled';
          return send(200, intent);
        }
        const expanded = url.searchParams.getAll('expand[]').includes('latest_charge') || url.searchParams.getAll('expand[0]').includes('latest_charge');
        const charge = intent.latest_charge
          ? { id: intent.latest_charge, object: 'charge', payment_method_details: { type: 'card', card: { brand: 'visa', last4: '4242' } } }
          : null;
        return send(200, { ...intent, latest_charge: expanded ? charge : intent.latest_charge });
      }
      if (req.method === 'POST' && url.pathname === '/v1/refunds') {
        if (key && refunds.some((r) => r.idempotencyKey === key)) return send(200, { id: `re_dup`, object: 'refund' });
        refunds.push({ payment_intent: form.get('payment_intent')!, amount: Number(form.get('amount')), idempotencyKey: key });
        return send(200, { id: `re_${++n}`, object: 'refund' });
      }
      send(404, { error: { type: 'invalid_request_error', message: `No such route ${url.pathname}` } });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    server,
    intents,
    refunds,
    calls,
    failNext: () => { failNext = true; },
    /** What happens when the traveller confirms the Payment Element with a test card. */
    succeed(id: string) {
      const intent = intents.get(id)!;
      Object.assign(intent, { status: 'succeeded', latest_charge: `ch_${id}`, last_payment_error: null });
    },
    decline(id: string, declineCode = 'insufficient_funds') {
      Object.assign(intents.get(id)!, { status: 'requires_payment_method', last_payment_error: { code: 'card_declined', decline_code: declineCode } });
    },
  };
}
