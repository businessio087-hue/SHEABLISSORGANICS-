import { createSupabaseAdmin, json } from '../../server/vercel-yoco.mjs';

const clean = (value, maxLength) => String(value ?? '').trim().slice(0, maxLength);

export default async function getOrderStatus(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return json(res, 405, { error: 'Method not allowed.' });
  }

  const orderId = clean(req.query?.order_id, 64);
  if (!orderId) return json(res, 400, { error: 'Missing order ID.' });

  try {
    const supabase = createSupabaseAdmin();
    const { data: order, error } = await supabase.from('yoco_orders')
      .select('order_id,status,amount_cents,currency,provider_mode')
      .eq('order_id', orderId)
      .maybeSingle();
    if (error) throw error;
    if (!order) return json(res, 404, { error: 'Order not found.' });
    return json(res, 200, {
      orderId: order.order_id,
      status: order.status,
      amount: order.amount_cents,
      currency: order.currency,
      processingMode: order.provider_mode,
    });
  } catch (error) {
    console.error('Vercel Yoco order status error:', error.message);
    return json(res, 500, { error: 'The payment service is temporarily unavailable.' });
  }
}
