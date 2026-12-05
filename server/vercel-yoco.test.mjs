import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createSupabaseAdmin, verifyYocoWebhookSignature } from './vercel-yoco.mjs';

const SECRET = `whsec_${Buffer.from('isolated-yoco-webhook-test-secret').toString('base64')}`;

function signedHeaders(body, now = 1800000000000) {
  const headers = {
    'webhook-id': 'evt_isolated_test',
    'webhook-timestamp': String(Math.floor(now / 1000)),
  };
  const signature = crypto.createHmac('sha256', Buffer.from(SECRET.slice('whsec_'.length), 'base64'))
    .update(`${headers['webhook-id']}.${headers['webhook-timestamp']}.${body.toString('utf8')}`)
    .digest('base64');
  headers['webhook-signature'] = `v1,${signature}`;
  return headers;
}

test('accepts a valid Yoco webhook signature', () => {
  const body = Buffer.from('{"type":"payment.succeeded"}');
  assert.equal(verifyYocoWebhookSignature(body, signedHeaders(body), SECRET, 1800000000000), true);
});

test('rejects a signature for a changed body', () => {
  const body = Buffer.from('{"type":"payment.succeeded"}');
  assert.equal(verifyYocoWebhookSignature(Buffer.from('{"type":"payment.failed"}'), signedHeaders(body), SECRET, 1800000000000), false);
});

test('rejects stale timestamps and secrets without the Yoco prefix', () => {
  const body = Buffer.from('{"type":"payment.succeeded"}');
  const headers = signedHeaders(body, 1800000000000);
  assert.equal(verifyYocoWebhookSignature(body, headers, SECRET, 1800000300000), false);
  assert.equal(verifyYocoWebhookSignature(body, headers, 'invalid-secret', 1800000000000), false);
});

test('creates the Supabase server client with the configured secret key or its fallback', () => {
  const names = ['SUPABASE_URL', 'VITE_SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY'];
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  try {
    process.env.SUPABASE_URL = 'https://project.supabase.co';
    delete process.env.VITE_SUPABASE_URL;
    process.env.SUPABASE_SECRET_KEY = 'configured-secret-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'fallback-service-role-key';
    assert.equal(createSupabaseAdmin().supabaseKey, 'configured-secret-key');

    delete process.env.SUPABASE_SECRET_KEY;
    assert.equal(createSupabaseAdmin().supabaseKey, 'fallback-service-role-key');
  } finally {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
});
