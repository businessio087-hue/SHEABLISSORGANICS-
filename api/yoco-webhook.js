import { createSupabaseAdmin, json, readRawBody, verifyYocoWebhookSignature } from '../server/vercel-yoco.mjs';

export const config = { api: { bodyParser: false } };

const getHeader = (req, name) => {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
};

const clean = (value, maxLength) => String(value ?? '').trim().slice(0, maxLength);

export default async function yocoWebhook(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return json(res, 405, { error: 'Method not allowed.' });
  }

  try {
    const rawBody = await readRawBody(req);
    const headers = {
      'webhook-id': getHeader(req, 'webhook-id'),
      'webhook-timestamp': getHeader(req, 'webhook-timestamp'),
      'webhook-signature': getHeader(req, 'webhook-signature'),
    };
    if (!verifyYocoWebhookSignature(rawBody, headers, process.env.YOCO_WEBHOOK_SECRET)) {
      return json(res, 403, { error: 'Invalid Yoco webhook signature.' });
    }

    let event;
    try {
      event = JSON.parse(rawBody.toString('utf8'));
    } catch {
      return json(res, 400, { error: 'Invalid Yoco webhook event.' });
    }
    if (!['payment.succeeded', 'payment.failed'].includes(event.type)) {
      return json(res, 200, { received: true });
    }

    const payment = event.payload || {};
    const orderId = clean(payment.metadata?.orderId, 64);
    const paymentId = clean(payment.id, 128);
    if (!clean(event.id, 128) || !orderId || !paymentId) {
      return json(res, 400, { error: 'Invalid Yoco payment event.' });
    }

    const supabase = createSupabaseAdmin();
    const { data: order, error: selectError } = await supabase.from('yoco_orders')
      .select('order_id,status,amount_cents,currency')
      .eq('order_id', orderId)
      .maybeSingle();
    if (selectError) throw selectError;
    if (!order) return json(res, 404, { error: 'Order not found.' });

    const isSuccess = event.type === 'payment.succeeded';
    const amountMatches = Number(payment.amount) === Number(order.amount_cents);
    const currencyMatches = payment.currency === order.currency;
    if (isSuccess && (!amountMatches || !currencyMatches || payment.status !== 'succeeded')) {
      const { error } = await supabase.from('yoco_orders')
        .update({
          status: 'amount_mismatch',
          payment_id: paymentId,
          provider_event_id: event.id,
          provider_mode: payment.mode || null,
        })
        .eq('order_id', orderId)
        .neq('status', 'paid');
      if (error) throw error;
      return json(res, 200, { received: true });
    }

    const { error: updateError } = await supabase.from('yoco_orders')
      .update({
        status: isSuccess ? 'paid' : 'failed',
        payment_id: paymentId,
        provider_event_id: event.id,
        provider_mode: payment.mode || null,
        updated_at: new Date().toISOString(),
      })
      .eq('order_id', orderId)
      .neq('status', 'paid');
    if (updateError) throw updateError;
    return json(res, 200, { received: true });
  } catch (error) {
    const status = Number(error.statusCode) || 500;
    if (status >= 500) console.error('Vercel Yoco webhook error:', error.message);
    return json(res, status, {
      error: status >= 500 ? 'The payment service is temporarily unavailable.' : error.message,
    });
  }
}
