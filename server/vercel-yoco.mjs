import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

export const json = (res, status, body) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
};

export const readRawBody = async (req, maxBytes = 1024 * 1024) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      throw Object.assign(new Error('Request body is too large.'), { statusCode: 413 });
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
};

export const createSupabaseAdmin = () => {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !secretKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY are required for server-side Supabase access.');
  }
  return createClient(url, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
};

export const verifyYocoWebhookSignature = (rawBody, headers, secret, now = Date.now()) => {
  const webhookId = headers['webhook-id'];
  const timestamp = headers['webhook-timestamp'];
  const signatures = headers['webhook-signature'];
  if (!secret || !webhookId || !timestamp || !signatures) return false;

  const timestampSeconds = Number(timestamp);
  if (!Number.isFinite(timestampSeconds) || Math.abs(now / 1000 - timestampSeconds) > 180) return false;

  const encodedSecret = secret.startsWith('whsec_') ? secret.slice('whsec_'.length) : '';
  if (!encodedSecret) return false;
  const signedContent = `${webhookId}.${timestamp}.${rawBody.toString('utf8')}`;
  const expected = crypto.createHmac('sha256', Buffer.from(encodedSecret, 'base64'))
    .update(signedContent)
    .digest();

  return String(signatures).split(/\s+/).some((part) => {
    const suppliedSignature = part.split(',')[1];
    if (!suppliedSignature) return false;
    const supplied = Buffer.from(suppliedSignature, 'base64');
    return expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied);
  });
};
