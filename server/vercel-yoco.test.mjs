import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { verifyYocoWebhookSignature } from './vercel-yoco.mjs';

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
