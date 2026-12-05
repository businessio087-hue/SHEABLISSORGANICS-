import crypto from 'node:crypto';
import { findVariant } from '../shared/catalog.mjs';
import { createSupabaseAdmin, json, readRawBody } from '../server/vercel-yoco.mjs';

export const config = { api: { bodyParser: false } };

const clean = (value, maxLength) => String(value ?? '').trim().slice(0, maxLength);

const validateInput = (body) => {
  const customer = body?.customer || {};
  const name = clean(customer.name, 255);
  const email = clean(customer.email, 320).toLowerCase();
  const phone = clean(customer.phone, 40);
  const streetAddress = clean(customer.streetAddress, 255);
  const suburb = clean(customer.suburb, 120);
  const postalCode = clean(customer.postalCode, 10);
  const buildingType = clean(customer.buildingType, 80);
  const companyName = clean(customer.companyName, 160);
  const address = [companyName, buildingType, streetAddress, `${suburb}, ${postalCode}`].filter(Boolean).join('\n');

  if (!name || !phone || !streetAddress || !suburb || !postalCode || !buildingType
    || !/^[0-9]{4}$/.test(postalCode)
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    || !/^\+?[0-9()\-\s]{7,39}$/.test(phone)) {
    throw Object.assign(new Error('Please provide a valid name, email, phone number, and complete delivery address.'), { statusCode: 400 });
  }
  if (!Array.isArray(body?.items) || body.items.length < 1 || body.items.length > 20) {
    throw Object.assign(new Error('Choose at least one product before starting payment.'), { statusCode: 400 });
  }

  const items = body.items.map((item) => {
    const variant = findVariant(clean(item.product, 120), clean(item.size, 32));
    const quantity = Number(item.quantity);
    if (!variant || !Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
      throw Object.assign(new Error('One or more selected product options are invalid.'), { statusCode: 400 });
    }
    return {
      product: variant.product,
      name: variant.name || variant.product,
      category: variant.category,
      size: variant.size,
      description: variant.description,
      amountZar: variant.amountZar,
      amountCents: variant.amountZar * 100,
      quantity,
    };
  });

  const amountCents = items.reduce((sum, item) => sum + item.amountCents * item.quantity, 0);
  if (!Number.isSafeInteger(amountCents) || amountCents < 200) {
    throw Object.assign(new Error('Yoco requires a minimum payment of R2.00.'), { statusCode: 400 });
  }
  return { name, email, phone, address, items, amountCents };
};

const getOrigin = (req) => {
  const host = process.env.VERCEL_URL
    || String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!host) return null;
  const normalizedHost = host.replace(/^https?:\/\//i, '').replace(/\/$/, '');
  const protocol = normalizedHost.startsWith('localhost') ? 'http' : 'https';
  return `${protocol}://${normalizedHost}`;
};

const errorStatus = (error) => Number(error.statusCode) || 500;

export default async function createCheckout(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return json(res, 405, { error: 'Method not allowed.' });
  }
  if (!process.env.YOCO_SECRET_KEY) {
    return json(res, 503, { error: 'Yoco checkout is not configured for this environment yet.' });
  }

  try {
    const rawBody = await readRawBody(req);
    let body;
    try {
      body = JSON.parse(rawBody.toString('utf8') || '{}');
    } catch {
      return json(res, 400, { error: 'Invalid checkout request.' });
    }

    const input = validateInput(body);
    const origin = getOrigin(req);
    if (!origin) return json(res, 400, { error: 'The checkout origin could not be determined.' });

    const orderId = `SB-${crypto.randomUUID()}`;
    const referenceNumber = `SBR-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const supabase = createSupabaseAdmin();
    const { error: insertError } = await supabase.from('yoco_orders').insert({
      order_id: orderId,
      reference_number: referenceNumber,
      status: 'pending',
      amount_cents: input.amountCents,
      currency: 'ZAR',
      customer_name: input.name,
      customer_email: input.email,
      customer_phone: input.phone,
      delivery_address: input.address,
      items: input.items,
    });
    if (insertError) throw insertError;

    const checkoutPayload = {
      amount: input.amountCents,
      currency: 'ZAR',
      cancelUrl: `${origin}/?payment=cancelled&order_id=${encodeURIComponent(orderId)}`,
      successUrl: `${origin}/?payment=returning&order_id=${encodeURIComponent(orderId)}`,
      failureUrl: `${origin}/?payment=failed&order_id=${encodeURIComponent(orderId)}`,
      metadata: { orderId, referenceNumber, customerEmail: input.email },
      subtotalAmount: input.amountCents,
      lineItems: input.items.map((item) => ({
        displayName: `${item.product} — ${item.size}`,
        quantity: item.quantity,
        pricingDetails: { price: item.amountCents },
        description: item.description,
      })),
      clientReferenceId: orderId,
      externalId: orderId,
    };

    const response = await fetch('https://payments.yoco.com/api/checkouts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.YOCO_SECRET_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': orderId,
      },
      body: JSON.stringify(checkoutPayload),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.redirectUrl) {
      const { error: updateError } = await supabase.from('yoco_orders')
        .update({ status: 'checkout_error', updated_at: new Date().toISOString() })
        .eq('order_id', orderId);
      if (updateError) console.error('Could not mark the failed checkout order:', updateError.message);
      console.error('Yoco checkout creation failed:', response.status, result?.message || result?.error || 'unknown error');
      return json(res, 502, { error: 'Yoco could not start the secure checkout. Please try again.' });
    }

    const processingMode = result.processingMode || (process.env.YOCO_SECRET_KEY.startsWith('sk_live_') ? 'live' : 'test');
    const { error: updateError } = await supabase.from('yoco_orders')
      .update({ checkout_id: result.id || null, provider_mode: processingMode })
      .eq('order_id', orderId);
    if (updateError) throw updateError;

    return json(res, 200, { redirectUrl: result.redirectUrl, orderId, referenceNumber, processingMode });
  } catch (error) {
    const status = errorStatus(error);
    if (status >= 500) console.error('Vercel Yoco checkout error:', error.message);
    return json(res, status, {
      error: status >= 500 ? 'The payment service is temporarily unavailable. Please try again.' : error.message,
    });
  }
}
