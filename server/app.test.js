const crypto = require('crypto');
const test = require('node:test');
const assert = require('node:assert/strict');

const { createDefaultSettings, readSiteSettings, normalizeProductPayload, isValidInternationalPhone, isMatchingPayChanguPayment, verifyPayChanguWebhookSignature, app, createCustomerToken, getCustomerTokenUserId } = require('./app');
const db = require('./services/db');

test('default payment settings include the configured account details', () => {
  const settings = createDefaultSettings();

  assert.equal(settings.paymentAccountName, 'John Botha');
  assert.equal(settings.paymentAccountNumber, '0880058488');
  assert.equal(settings.paymentReferenceLabel, 'Reference number');
  assert.ok(settings.paymentInstructions.includes('Send the money to that number'));
  assert.ok(settings.paymentInstructions.includes('John Botha'));
  assert.equal(settings.aboutPage.visionTitle, 'Local stories, shared through art.');
  assert.equal(settings.aboutPage.facts.length, 4);

  const persisted = readSiteSettings();
  assert.equal(persisted.paymentAccountName, 'John Botha');
  assert.equal(persisted.paymentAccountNumber, '0880058488');
});

test('stock status flags low inventory and high inventory correctly', () => {
  assert.deepEqual(db.getStockStatus(0), { label: 'Out of Stock', cls: 'danger', amount: 0 });
  assert.deepEqual(db.getStockStatus(4), { label: 'Low Stock', cls: 'warning', amount: 4 });
  assert.deepEqual(db.getStockStatus(6), { label: 'High Stock', cls: 'success', amount: 6 });
  assert.deepEqual(db.getStockStatus(12), { label: 'High Stock', cls: 'success', amount: 12 });
});

test('missing stock values stay at zero unless explicitly provided', async () => {
  const normalized = await normalizeProductPayload({ name: 'Sample artwork', price: 3000 });
  assert.equal(normalized.stock, 0);
  assert.equal(normalized.in_stock, false);

  const explicit = await normalizeProductPayload({ name: 'Sample artwork', price: 3000, stock: 12 });
  assert.equal(explicit.stock, 12);
  assert.equal(explicit.in_stock, true);
});

test('international phone numbers must be valid E.164 values', () => {
  assert.equal(isValidInternationalPhone('+265991234567'), true);
  assert.equal(isValidInternationalPhone('+447911123456'), true);
  assert.equal(isValidInternationalPhone('0991234567'), false);
  assert.equal(isValidInternationalPhone('+0123456789'), false);
});

test('PayChangu payment verification requires a matching successful transaction', () => {
  const order = { payment_reference: 'MC-test-reference', total_amount: 12500 };
  const payment = {
    status: 'success',
    data: {
      status: 'success',
      tx_ref: 'MC-test-reference',
      amount: 12500,
      currency: 'MWK'
    }
  };

  assert.equal(isMatchingPayChanguPayment(payment, order), true);
  assert.equal(isMatchingPayChanguPayment({ ...payment, data: { ...payment.data, amount: 1 } }, order), false);
  assert.equal(isMatchingPayChanguPayment({ ...payment, data: { ...payment.data, tx_ref: 'other' } }, order), false);
  assert.equal(isMatchingPayChanguPayment({ ...payment, data: { ...payment.data, currency: 'USD' } }, order), false);
  assert.equal(isMatchingPayChanguPayment({ ...payment, data: { ...payment.data, status: 'pending' } }, order), false);
});

test('PayChangu webhooks require the expected raw-body HMAC signature', () => {
  const payload = Buffer.from('{"tx_ref":"MC-test-reference"}');
  const secret = 'test-webhook-secret';
  const signature = crypto.createHmac('sha256', secret).update(payload).digest('hex');

  assert.equal(verifyPayChanguWebhookSignature(payload, signature, secret), true);
  assert.equal(verifyPayChanguWebhookSignature(payload, signature, 'wrong-secret'), false);
  assert.equal(verifyPayChanguWebhookSignature(payload, 'invalid', secret), false);
});

test('customer tokens still validate when no secret is configured', () => {
  const previous = process.env.ADMIN_TOKEN_SECRET;
  const previousEnvironment = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  delete process.env.ADMIN_TOKEN_SECRET;

  try {
    const token = createCustomerToken(42);
    assert.equal(getCustomerTokenUserId(token), 42);
  } finally {
    if (previous === undefined) {
      delete process.env.ADMIN_TOKEN_SECRET;
    } else {
      process.env.ADMIN_TOKEN_SECRET = previous;
    }
    if (previousEnvironment === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = previousEnvironment
  }
});

test('legacy empty-secret customer tokens still validate', () => {
  const previous = process.env.ADMIN_TOKEN_SECRET;
  const previousEnvironment = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  delete process.env.ADMIN_TOKEN_SECRET;

  try {
    const expiresAt = Date.now() + 60 * 60 * 1000;
    const tokenData = `customer.${expiresAt}.42`;
    const signature = crypto.createHmac('sha256', '').update(tokenData).digest('hex');
    const token = `${expiresAt}.42.${signature}`;
    assert.equal(getCustomerTokenUserId(token), 42);
  } finally {
    if (previous === undefined) {
      delete process.env.ADMIN_TOKEN_SECRET;
    } else {
      process.env.ADMIN_TOKEN_SECRET = previous;
    }
    if (previousEnvironment === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = previousEnvironment
  }
});

test('non-development tokens reject development secrets and require a configured secret', () => {
  const previousSecret = process.env.ADMIN_TOKEN_SECRET;
  const previousEnvironment = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  delete process.env.ADMIN_TOKEN_SECRET;
  const developmentToken = createCustomerToken(42);

  try {
    delete process.env.NODE_ENV;
    assert.equal(getCustomerTokenUserId(developmentToken), null);
    assert.throws(() => createCustomerToken(42), /ADMIN_TOKEN_SECRET/);

    process.env.ADMIN_TOKEN_SECRET = 'test-secret-that-is-at-least-32-characters';
    const productionToken = createCustomerToken(42);
    assert.equal(getCustomerTokenUserId(productionToken), 42);
  } finally {
    if (previousSecret === undefined) delete process.env.ADMIN_TOKEN_SECRET
    else process.env.ADMIN_TOKEN_SECRET = previousSecret
    if (previousEnvironment === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = previousEnvironment
  }
});

test('admin API rejects requests without a bearer token', async () => {
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise(resolve => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const protectedRoutes = [
      { path: '/api/admin/customers', method: 'GET' },
      { path: '/api/admin/messages/1/read', method: 'PATCH' },
      { path: '/api/admin/credentials', method: 'PUT' },
      { path: '/api/user/1', method: 'GET' },
      { path: '/api/user/1', method: 'PATCH' },
      { path: '/api/user/1/avatar', method: 'PUT' },
      { path: '/api/user/1/orders', method: 'GET' },
      { path: '/api/payments/paychangu/initiate', method: 'POST' },
      { path: '/api/payments/paychangu/verify?tx_ref=example', method: 'GET' }
    ];
    for (const route of protectedRoutes) {
      const response = await fetch(baseUrl + route.path, { method: route.method });
      assert.equal(response.status, 401, `${route.path} should require authentication`);
    }
  } finally {
    await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  }
});

test('API CORS allows the current Cloudflare frontend origin', async () => {
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise(resolve => server.once('listening', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const response = await fetch(`${baseUrl}/api/signup`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://mthunzi-creations.blessingschibwana44.workers.dev',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type'
      }
    });

    assert.equal(response.status, 204);
    assert.equal(response.headers.get('access-control-allow-origin'), 'https://mthunzi-creations.blessingschibwana44.workers.dev');
  } finally {
    await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  }
});
