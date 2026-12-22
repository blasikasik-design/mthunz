require('dotenv').config();
const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const cors = require('cors');
const cloudinary = require('cloudinary').v2;
const { rateLimit } = require('express-rate-limit');
const db = require('./services/db');
const auth = require('./services/auth');
const settingsPath = path.join(__dirname, 'data', 'site-settings.json');
const defaultAppOrigin = 'https://mthunzi-creations.blessingschibwana44.workers.dev';
const allowedAppOrigins = [...new Set([defaultAppOrigin, process.env.CORS_ORIGIN].filter(Boolean))];
const developmentTokenSecret = 'mthunzi-local-dev-secret';
const tokenLifetimeMs = 8 * 60 * 60 * 1000;

function allowsDevelopmentTokenSecrets() {
  return ['development', 'test'].includes(process.env.NODE_ENV);
}

function getTokenSecret() {
  const configured = process.env.ADMIN_TOKEN_SECRET;
  if (configured && configured.trim()) return configured;
  if (!allowsDevelopmentTokenSecrets()) {
    throw new Error('ADMIN_TOKEN_SECRET must be configured in production.');
  }
  return developmentTokenSecret;
}

function getTokenSecrets() {
  const configured = process.env.ADMIN_TOKEN_SECRET;
  if (configured && configured.trim()) return [configured];
  return allowsDevelopmentTokenSecrets() ? [developmentTokenSecret, ''] : [];
}

function assertProductionSecurityConfig() {
  const secret = String(process.env.ADMIN_TOKEN_SECRET || '').trim();
  if (!allowsDevelopmentTokenSecrets() && secret.length < 32) {
    throw new Error('Set ADMIN_TOKEN_SECRET to a random value of at least 32 characters outside development and test.');
  }
}

function verifySignedValue(tokenData, signature, secrets) {
  const received = Buffer.from(signature, 'hex');
  for (const secret of secrets) {
    const expected = crypto.createHmac('sha256', secret).update(tokenData).digest();
    if (received.length === expected.length && crypto.timingSafeEqual(received, expected)) {
      return true;
    }
  }
  return false;
}

const app = express();
app.set('trust proxy', 1);

const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Please try again in 15 minutes.' }
});
const signupRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many account creation attempts. Please try again later.' }
});

if (!process.env.CLOUDINARY_URL && process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET
  });
}

function createDefaultSettings() {
  return {
    storeName: 'Mthunzi Creations',
    storeEmail: 'mthunzicreations@gmail.com',
    storePhone: '+265 881799537',
    storeAddress: 'Lunzu Trading Centre, Off M1 Road, Blantyre.',
    storeDescription: 'Mthunzi Creations is a creative enterprise that offers different artistic services to meet your needs. We do screen printing, painting and drawing, illustrations, sign-writing, art lessons and consultancy. We are known for our best quality work.',
    aboutTitle: 'Mthunzi Born to Create',
    aboutText: 'Mthunzi Creations is a creative enterprise that offers different artistic services to meet your needs. We do screen printing, painting and drawing, illustrations, sign-writing, art lessons and consultancy. We are known for our best quality work.',
    aboutPage: {
      heroEyebrow: 'Mthunzi · Artist & founder',
      heroTitle: 'Art shaped by place, made with',
      heroTitleAccent: 'purpose.',
      heroText: 'From a studio in Blantyre, Mthunzi creates expressive work that turns observation, memory, and everyday Malawian life into colour, line, and form.',
      heroImage: 'https://images.unsplash.com/photo-1541961017774-22349e4a1262?auto=format&fit=crop&w=1100&q=90',
      heroImageAlt: 'Expressive original artwork',
      heroImageCaption: 'Colour, culture & connection',
      heroPrimaryLabel: 'View available work',
      heroSecondaryLabel: 'Contact the studio',
      statementLocation: 'Based in Blantyre, Malawi',
      statementQuote: 'The goal is not only to make something beautiful. It is to make something honest: work that carries a feeling, starts a conversation, and stays with you.',
      profileEyebrow: 'The story',
      profileTitle: 'From first marks to an independent',
      profileTitleAccent: 'studio.',
      profileLead: 'Mthunzi’s practice began with curiosity: a natural instinct to draw, observe, and translate the world around him into images.',
      profileStory: 'Largely self-taught, he learned by making: experimenting with drawing, painting, illustration, and print until each medium became part of a distinctive visual language. The process was patient, practical, and shaped by a belief that strong creative work comes from attention and consistency.\n\nThat personal practice grew into Mthunzi Creations, an independent creative enterprise in Blantyre. Today the studio produces original artwork and also works across screen printing, murals, sign-writing, illustration, art lessons, and creative consultancy.',
      profileImage: 'https://images.unsplash.com/photo-1513364776144-60967b0f800f?auto=format&fit=crop&w=1000&q=90',
      profileDetailImage: 'https://images.unsplash.com/photo-1579783902614-a3fb3927b6a5?auto=format&fit=crop&w=700&q=90',
      profileImageAlt: 'Artist tools and paint in a working studio',
      profileDetailImageAlt: 'Detail of an original artwork',
      profileCaption: 'Working across painting, drawing, print, and public art',
      profileButtonLabel: 'Work with the studio',
      facts: [
        { title: 'Blantyre', detail: 'Home of the studio' },
        { title: 'Self-taught', detail: 'Built through practice' },
        { title: 'Multi-disciplinary', detail: 'From canvas to public space' },
        { title: 'Malawian made', detail: 'Created with local perspective' }
      ],
      visionEyebrow: 'The studio vision',
      visionTitle: 'Local stories, shared through art.',
      visionText: 'Mthunzi Creations is guided by a vision to make thoughtful, honest work rooted in Malawian life and to share it with people everywhere. The studio brings artists, communities, and collectors together through craft, collaboration, and a lasting respect for where each story begins.',
      visionOwner: 'Mthunzi · Artist & founder',
      visionImage: 'https://images.unsplash.com/photo-1541961017774-22349e4a1262?auto=format&fit=crop&w=1000&q=90',
      visionImageAlt: 'Artwork in the Mthunzi Creations studio',
      practiceEyebrow: 'The practice',
      practiceTitle: 'Built for expression in many forms.',
      practiceText: 'The studio brings the same attention to craft and storytelling to every scale of work.',
      practiceItems: ['Original painting & drawing', 'Private commissions', 'Murals & public artwork', 'Illustration & sign-writing', 'Screen printing', 'Lessons & creative consultancy'],
      ctaEyebrow: 'Create together',
      ctaTitle: 'Have an idea for a custom piece?',
      ctaText: 'From private commissions to murals and illustration, bring your story to the studio.',
      ctaButtonLabel: 'Start a conversation'
    },
    contactHeading: 'We’re here to help you order, enquire, and create with confidence.',
    contactIntro: 'Whether you are looking for a custom piece, a quick order update, or help with payment proof, our team responds quickly and professionally.',
    contactPhone: '+265 881799537',
    contactEmail: 'mthunzicreations@gmail.com',
    contactAddress: 'Lunzu Trading Centre, Off M1 Road, Blantyre.',
    paymentAccountName: 'John Botha',
    paymentAccountNumber: '0880058488',
    paymentReferenceLabel: 'Reference number',
    paymentInstructions: 'Send the money to that number and the account name is John Botha. Please include the reference number in your payment note so we can match it quickly.',
    currency: 'MK — Malawian Kwacha',
    shippingThreshold: 'MK 50,000',
    storeOpen: true,
    lowStockAlerts: true,
    orderNotifications: true,
    categories: [
      { id: 'paintings', name: 'Paintings' },
      { id: 'drawings', name: 'Drawings' },
      { id: 't-shirts', name: 'T-Shirts' },
      { id: 'sculptures', name: 'Sculptures' },
      { id: 'prints', name: 'Prints' }
    ]
  };
}

function normalizeCategory(raw) {
  if (typeof raw === 'string') {
    const name = raw.trim();
    if (!name) return null;
    return { id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, ''), name };
  }
  if (!raw || typeof raw !== 'object') return null;
  const name = String(raw.name || '').trim();
  if (!name) return null;
  const id = String(raw.id || '').trim() || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  return { id, name };
}

function normalizeCategories(rawCategories) {
  const defaults = createDefaultSettings().categories;
  const source = Array.isArray(rawCategories) ? rawCategories : defaults;
  const categories = source.map(normalizeCategory).filter(Boolean);
  return categories.length ? categories : defaults;
}

function normalizeSiteSettings(settings) {
  const defaults = createDefaultSettings();
  return {
    ...defaults,
    ...(settings || {}),
    categories: normalizeCategories(settings && settings.categories)
  };
}

function readSiteSettings() {
  try {
    const raw = fs.readFileSync(settingsPath, 'utf8');
    return normalizeSiteSettings(JSON.parse(raw));
  } catch (error) {
    return createDefaultSettings();
  }
}

async function getSiteSettings() {
  return normalizeSiteSettings(await db.getSiteSettings() || readSiteSettings());
}

async function saveSiteSettings(settings) {
  return db.saveSiteSettings(normalizeSiteSettings(settings));
}

async function ensureSchema() {
  const schemaPath = path.join(__dirname, '..', 'database', 'init.sql');
  await db.query(fs.readFileSync(schemaPath, 'utf8'));
  await db.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS addresses JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS privacy_accepted_at TIMESTAMPTZ;
    ALTER TABLE products ADD COLUMN IF NOT EXISTS badge VARCHAR(40) DEFAULT '';
    ALTER TABLE products ADD COLUMN IF NOT EXISTS stock INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE IF NOT EXISTS removed_accounts (
      email_hash CHAR(64) PRIMARY KEY,
      removed_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE orders ALTER COLUMN user_id DROP NOT NULL;
    ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_user_id_fkey;
    ALTER TABLE orders ADD CONSTRAINT orders_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_reference VARCHAR(120) UNIQUE;
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status VARCHAR(30) NOT NULL DEFAULT 'pending';
    ALTER TABLE messages ADD COLUMN IF NOT EXISTS is_read BOOLEAN NOT NULL DEFAULT false;
  `);
  if (!await db.getSiteSettings()) {
    await db.saveSiteSettings(readSiteSettings());
  }
}

async function ensureAdminCredentials() {
  const existing = await db.query('SELECT id FROM admin_credentials WHERE id = 1');
  if (existing.rowCount) return;

  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  if (!email || !password) return;

  const passwordHash = await bcrypt.hash(password, 12);
  await db.query(
    'INSERT INTO admin_credentials (id, email, password_hash) VALUES (1, $1, $2) ON CONFLICT (id) DO NOTHING',
    [email, passwordHash]
  );
}

function createAdminToken(authVersion) {
  const secret = getTokenSecret();
  const expiresAt = Date.now() + tokenLifetimeMs;
  const tokenData = `${expiresAt}.${authVersion}`;
  const signature = crypto.createHmac('sha256', secret).update(tokenData).digest('hex');
  return `${tokenData}.${signature}`;
}

function getAdminTokenVersion(token) {
  if (!token || typeof token !== 'string') return null;
  const [expiresAt, authVersion, signature] = token.split('.');
  if (!/^\d+$/.test(expiresAt || '') || !/^\d+$/.test(authVersion || '') || !/^[a-f0-9]{64}$/.test(signature || '') || Number(expiresAt) <= Date.now()) {
    return null;
  }
  const tokenData = `${expiresAt}.${authVersion}`;
  return verifySignedValue(tokenData, signature, getTokenSecrets()) ? Number(authVersion) : null;
}

function createCustomerToken(userId) {
  const secret = getTokenSecret();
  const expiresAt = Date.now() + tokenLifetimeMs;
  const tokenData = `customer.${expiresAt}.${userId}`;
  const signature = crypto.createHmac('sha256', secret).update(tokenData).digest('hex');
  return `${expiresAt}.${userId}.${signature}`;
}

function getCustomerTokenUserId(token) {
  if (!token || typeof token !== 'string') return null;
  const [expiresAt, userId, signature] = token.split('.');
  if (!/^\d+$/.test(expiresAt || '') || !/^\d+$/.test(userId || '') || !/^[a-f0-9]{64}$/.test(signature || '') || Number(expiresAt) <= Date.now()) {
    return null;
  }
  const tokenData = `customer.${expiresAt}.${userId}`;
  return verifySignedValue(tokenData, signature, getTokenSecrets()) ? Number(userId) : null;
}

function requireCustomer(req, res, next) {
  const authorization = req.get('authorization') || '';
  const match = authorization.match(/^Bearer (.+)$/i);
  const userId = match ? getCustomerTokenUserId(match[1]) : null;
  const requestedUserId = Number.parseInt(req.params.id, 10);
  if (!userId || userId !== requestedUserId) {
    return res.status(401).json({ error: 'Customer authentication required.' });
  }
  req.customerId = userId;
  next();
}

function requireAuthenticatedCustomer(req, res, next) {
  const authorization = req.get('authorization') || '';
  const match = authorization.match(/^Bearer (.+)$/i);
  const userId = match ? getCustomerTokenUserId(match[1]) : null;
  if (!userId) {
    return res.status(401).json({ error: 'Customer authentication required.' });
  }
  req.customerId = userId;
  next();
}

function isMatchingPayChanguPayment(response, order) {
  const payment = response && response.data;
  return response && response.status === 'success' && payment &&
    String(payment.status).toLowerCase() === 'success' &&
    payment.tx_ref === order.payment_reference &&
    String(payment.currency).toUpperCase() === 'MWK' &&
    Number(payment.amount) === Number(order.total_amount);
}

function verifyPayChanguWebhookSignature(payload, signature, secret) {
  if (!Buffer.isBuffer(payload) || !secret || !/^[a-f0-9]{64}$/i.test(String(signature || ''))) {
    return false;
  }
  const received = Buffer.from(signature, 'hex');
  const expected = crypto.createHmac('sha256', secret).update(payload).digest();
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}

async function requireAdmin(req, res, next) {
  const authorization = req.get('authorization') || '';
  const match = authorization.match(/^Bearer (.+)$/i);
  const tokenVersion = match ? getAdminTokenVersion(match[1]) : null;
  if (tokenVersion === null) {
    return res.status(401).json({ error: 'Admin authentication required.' });
  }
  try {
    const result = await db.query('SELECT auth_version FROM admin_credentials WHERE id = 1');
    if (!result.rowCount || Number(result.rows[0].auth_version) !== tokenVersion) {
      return res.status(401).json({ error: 'Admin session has expired. Please sign in again.' });
    }
    next();
  } catch (err) {
    console.error('Unable to verify admin session:', err.message || err);
    res.status(503).json({ error: 'Unable to verify admin session.' });
  }
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || '').trim());
}

function isStrongPassword(value) {
  return /^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(String(value || ''));
}

function isValidInternationalPhone(value) {
  return /^\+[1-9]\d{6,14}$/.test(String(value || '').trim());
}

async function uploadImageDataUrl(dataUrl, folder, maxBytes, allowedFormats, maxDimension = 1600) {
  const match = String(dataUrl || '').match(/^data:image\/([a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    const error = new Error('Invalid image data payload.');
    error.code = 'INVALID_IMAGE_DATA';
    throw error;
  }
  if (allowedFormats && !allowedFormats.includes(match[1].toLowerCase())) {
    const error = new Error('Please choose a valid JPG, PNG, or WebP image.');
    error.code = 'INVALID_IMAGE_DATA';
    throw error;
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > maxBytes) {
    const error = new Error(`Image is too large. Maximum size is ${Math.round(maxBytes / (1024 * 1024))} MB.`);
    error.code = 'IMAGE_TOO_LARGE';
    throw error;
  }
  const configuration = cloudinary.config();
  if (!configuration.cloud_name || !configuration.api_key || !configuration.api_secret) {
    const error = new Error('Cloudinary is not configured on the server.');
    error.code = 'CLOUDINARY_NOT_CONFIGURED';
    throw error;
  }
  return new Promise((resolve, reject) => {
    const upload = cloudinary.uploader.upload_stream({ folder, resource_type: 'image' }, (error, result) => {
      if (error) return reject(error);
      if (!result || !result.public_id) return reject(new Error('Cloudinary did not return an image identifier.'));
      resolve(cloudinary.url(result.public_id, {
        secure: true,
        resource_type: 'image',
        transformation: [
          { width: maxDimension, height: maxDimension, crop: 'limit' },
          { quality: 'auto', fetch_format: 'auto' }
        ]
      }));
    });
    upload.end(buffer);
  });
}

async function normalizeProductPayload(payload) {
  const next = { ...payload };
  const rawStock = next.stock;
  const normalizedStock = rawStock === undefined || rawStock === null || rawStock === ''
    ? 0
    : Number(rawStock);
  const stockValue = Number.isFinite(normalizedStock) ? Math.max(0, normalizedStock) : 0;
  next.stock = stockValue;
  next.in_stock = next.stock > 0;

  if (typeof next.image_url === 'string' && next.image_url.startsWith('data:image/')) {
    const maxBytes = Number(process.env.MAX_PRODUCT_IMAGE_BYTES || 80 * 1024 * 1024);
    next.image_url = await uploadImageDataUrl(next.image_url, 'mthunzi/products', maxBytes);
  }
  return next;
}

function handleProductImageError(err, res) {
  if (err.code === 'CLOUDINARY_NOT_CONFIGURED') {
    return res.status(503).json({ error: err.message });
  }
  if (err.code === 'IMAGE_TOO_LARGE') {
    return res.status(413).json({ error: err.message });
  }
  if (err.code === 'INVALID_IMAGE_DATA') {
    return res.status(400).json({ error: err.message });
  }
  return null;
}

let agedOrderUpdateStarted = false;

async function startServer(port) {
  assertProductionSecurityConfig();
  await ensureSchema();
  await ensureAdminCredentials();

  if (!agedOrderUpdateStarted) {
    agedOrderUpdateStarted = true;
    const updateAgedOrders = async () => {
      try {
        await db.expirePendingPayChanguOrders();
        await db.markOrdersDeliveredAfter30Days();
      } catch (err) {
        console.error('Unable to update order states:', err.message || err);
      }
    };
    updateAgedOrders();
    const deliveryInterval = setInterval(updateAgedOrders, 60 * 60 * 1000);
    deliveryInterval.unref();
  }

  const listen = nextPort => {
    const server = app.listen(nextPort, '0.0.0.0', () => {
      console.log(`Server started on http://localhost:${nextPort}`);
    });

    server.on('error', err => {
      if (err.code === 'EADDRINUSE') {
        const fallbackPort = nextPort + 1;
        console.warn(`Port ${nextPort} is busy. Trying http://localhost:${fallbackPort} instead.`);
        listen(fallbackPort);
      } else {
        console.error(err);
        process.exit(1);
      }
    });
  };

  listen(port);
}

if (require.main === module) {
  startServer(Number(process.env.PORT || 3000)).catch(err => {
    console.error('Schema initialization failed. Check DATABASE_URL and database permissions.');
    console.error(err.message || err);
    process.exit(1);
  });
}

module.exports = {
  createDefaultSettings,
  readSiteSettings,
  normalizeProductPayload,
  isValidInternationalPhone,
  isMatchingPayChanguPayment,
  verifyPayChanguWebhookSignature,
  createCustomerToken,
  getCustomerTokenUserId,
  app
};

app.use(cors({ origin: allowedAppOrigins }));
app.use(express.json({
  limit: '50mb',
  verify(req, res, buffer) {
    if (req.originalUrl.split('?')[0] === '/api/payments/paychangu/webhook') {
      req.rawBody = Buffer.from(buffer);
    }
  }
}));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload is too large.' });
  }
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'Invalid JSON payload.' });
  }
  next(err);
});
app.use('/assets', express.static(path.join(__dirname, '..', 'assets')));
app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) {
    return next();
  }
  return express.static(path.join(__dirname, '..', 'frontend'))(req, res, next);
});
app.use('/api/admin', (req, res, next) => {
  if (req.path === '/login') return next();
  return requireAdmin(req, res, next);
});

app.get('/api/products', async (req, res) => {
  try {
    const products = await db.getProducts();
    res.json({ data: products });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Unable to load products.' });
  }
});

app.get('/api/health', async (req, res) => {
  try {
    await db.checkConnection();
    res.json({ status: 'ok', database: 'connected' });
  } catch (err) {
    console.error('Database health check failed:', err.message);
    res.status(503).json({ status: 'error', database: 'unavailable' });
  }
});

app.post('/api/signup', signupRateLimit, async (req, res) => {
  try {
    const { name, email, phone, password, termsAccepted, privacyAccepted } = req.body;
    const normalizedPhone = String(phone || '').trim();
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Name, email, and password are required.' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (!isStrongPassword(password)) {
      return res.status(400).json({ error: 'Password must be at least 8 characters and include a letter and number.' });
    }
    if (normalizedPhone && !isValidInternationalPhone(normalizedPhone)) {
      return res.status(400).json({ error: 'Please enter a valid phone number with its country code.' });
    }
    if (termsAccepted !== true || privacyAccepted !== true) {
      return res.status(400).json({ error: 'You must agree to the Terms of Service and Privacy Policy.' });
    }
    const user = await auth.createUser({ name, email, phone: normalizedPhone || null, password });
    res.status(201).json({ data: { ...user, token: createCustomerToken(user.id) } });
  } catch (err) {
    console.error(err);
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Email already registered.' });
    }
    res.status(500).json({ error: 'Unable to create user.' });
  }
});

app.post('/api/login', loginRateLimit, async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (String(password).length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }
    const account = await auth.findUserByEmail(email);
    if (!account && await auth.wasAccountRemoved(email)) {
      return res.status(401).json({ error: 'Your account was removed by the store owner. Please contact the owner for more information.' });
    }
    const user = await auth.verifyUserPassword(account, password);
    if (!user) {
      return res.status(401).json({ error: 'Invalid login credentials.' });
    }
    res.json({ data: { ...user, token: createCustomerToken(user.id) } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Login failed.' });
  }
});

app.post('/api/admin/login', loginRateLimit, async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    const result = await db.query('SELECT id, email, password_hash, auth_version FROM admin_credentials WHERE id = 1');
    const admin = result.rows[0];
    if (!admin) {
      return res.status(503).json({ error: 'Admin login is not configured.' });
    }
    const passwordMatches = await bcrypt.compare(String(password), admin.password_hash);
    if (String(email).trim().toLowerCase() === admin.email && passwordMatches) {
      return res.json({ 
        data: { 
          id: admin.id,
          name: 'Admin',
          email: admin.email,
          token: createAdminToken(admin.auth_version)
        } 
      });
    }
    
    res.status(401).json({ error: 'Invalid admin credentials.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Login failed.' });
  }
});

app.put('/api/admin/credentials', async (req, res) => {
  try {
    const email = String(req.body && req.body.email || '').trim().toLowerCase();
    const currentPassword = String(req.body && req.body.currentPassword || '');
    const newPassword = String(req.body && req.body.newPassword || '');
    if (!email || !currentPassword) {
      return res.status(400).json({ error: 'Email and current password are required.' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (newPassword && !isStrongPassword(newPassword)) {
      return res.status(400).json({ error: 'New password must be at least 8 characters and include a letter and number.' });
    }

    const current = await db.query('SELECT password_hash FROM admin_credentials WHERE id = 1');
    const admin = current.rows[0];
    if (!admin || !await bcrypt.compare(currentPassword, admin.password_hash)) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }

    const passwordHash = newPassword ? await bcrypt.hash(newPassword, 12) : admin.password_hash;
    const updated = await db.query(
      'UPDATE admin_credentials SET email = $1, password_hash = $2, auth_version = auth_version + 1, updated_at = now() WHERE id = 1 RETURNING email',
      [email, passwordHash]
    );
    res.json({ data: { email: updated.rows[0].email } });
  } catch (err) {
    console.error(err);
    if (err.code === '23505') {
      return res.status(409).json({ error: 'That email is already in use.' });
    }
    res.status(500).json({ error: 'Unable to update admin credentials.' });
  }
});

app.get('/api/user/:id/orders', requireCustomer, async (req, res) => {
  try {
    const orders = await db.getOrdersForUser(req.customerId);
    res.json({ data: orders });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Unable to fetch your orders.' });
  }
});

app.put('/api/user/:id/avatar', requireCustomer, async (req, res) => {
  try {
    const avatarUrl = await uploadImageDataUrl(req.body && req.body.image, 'mthunzi/avatars', 5 * 1024 * 1024, ['jpeg', 'jpg', 'png', 'webp'], 512);
    const user = await auth.updateUser({ id: req.customerId, avatarUrl });
    if (!user) return res.status(404).json({ error: 'User not found.' });
    res.json({ data: user });
  } catch (err) {
    console.error('Customer avatar upload failed:', err.message || err);
    const imageErrorResponse = handleProductImageError(err, res);
    if (imageErrorResponse) return imageErrorResponse;
    res.status(502).json({ error: 'Unable to upload your photo. Please try again.' });
  }
});

app.get('/api/user/:id', requireCustomer, async (req, res) => {
  try {
    const user = await auth.findUserById(parseInt(req.params.id, 10));
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }
    res.json({ data: user });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Unable to fetch user.' });
  }
});

app.patch('/api/user/:id', requireCustomer, async (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { name, email, phone, password, removeAvatar, addresses } = req.body;
    const user = await auth.updateUser({ id, name, email, phone, password, addresses, avatarUrl: removeAvatar === true ? null : undefined });
    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }
    res.json({ data: user });
  } catch (err) {
    console.error(err);
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Email already registered.' });
    }
    res.status(500).json({ error: 'Unable to update user.' });
  }
});

// Admin endpoints
app.get('/api/admin/customers', async (req, res) => {
  try {
    const customers = await db.getCustomers();
    res.json({ data: customers });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Unable to fetch customers.' });
  }
});

app.delete('/api/admin/customers/:id', async (req, res) => {
  try {
    const customerId = parseInt(req.params.id, 10);
    if (!Number.isInteger(customerId) || customerId < 1) {
      return res.status(400).json({ error: 'Invalid customer ID.' });
    }
    const deleted = await db.deleteCustomer(customerId);
    if (!deleted) return res.status(404).json({ error: 'Customer not found.' });
    res.json({ data: { id: customerId, message: 'Customer account removed.' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Unable to remove customer account.' });
  }
});

app.get('/api/admin/orders', async (req, res) => {
  try {
    await db.markOrdersDeliveredAfter30Days();
    const orders = await db.getOrders();
    res.json({ data: orders });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Unable to fetch orders.' });
  }
});

app.patch('/api/admin/orders/:id', async (req, res) => {
  try {
    const orderId = parseInt(req.params.id, 10);
    const { status } = req.body;
    if (!status) {
      return res.status(400).json({ error: 'Order status is required.' });
    }
    const updated = await db.updateOrderStatus(orderId, status);
    if (!updated) {
      return res.status(404).json({ error: 'Order not found.' });
    }
    res.json({ data: updated });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Unable to update order status.' });
  }
});

app.get('/api/admin/messages', async (req, res) => {
  try {
    const messages = await db.getMessages();
    res.json({ data: messages });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Unable to fetch messages.' });
  }
});

app.patch('/api/admin/messages/:id/read', async (req, res) => {
  try {
    const messageId = parseInt(req.params.id, 10);
    if (!Number.isInteger(messageId) || messageId < 1) {
      return res.status(400).json({ error: 'Invalid message ID.' });
    }
    const message = await db.markMessageRead(messageId);
    if (!message) return res.status(404).json({ error: 'Message not found.' });
    res.json({ data: message });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Unable to mark message as read.' });
  }
});

app.delete('/api/admin/messages/:id', async (req, res) => {
  try {
    const messageId = parseInt(req.params.id, 10);
    if (!Number.isInteger(messageId) || messageId < 1) {
      return res.status(400).json({ error: 'Invalid message ID.' });
    }
    const deleted = await db.deleteMessage(messageId);
    if (!deleted) return res.status(404).json({ error: 'Message not found.' });
    res.json({ data: { id: messageId, message: 'Message deleted.' } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Unable to delete message.' });
  }
});

app.post('/api/payments/paychangu/initiate', requireAuthenticatedCustomer, async (req, res) => {
  const secretKey = String(process.env.PAYCHANGU_SECRET_KEY || '').trim();
  if (!secretKey) {
    return res.status(503).json({ error: 'PayChangu payments are not configured.' });
  }
  const appUrl = String(process.env.APP_URL || defaultAppOrigin).trim().replace(/\/+$/, '');
  let appOrigin;
  try {
    const configuredUrl = new URL(appUrl);
    if (configuredUrl.protocol !== 'https:' || configuredUrl.pathname !== '/' || configuredUrl.search || configuredUrl.hash || configuredUrl.username || configuredUrl.password) {
      throw new Error('APP_URL must be an HTTPS origin.');
    }
    appOrigin = configuredUrl.origin;
  } catch (error) {
    return res.status(503).json({ error: 'A public HTTPS APP_URL is required for PayChangu payments.' });
  }

  let order;
  const paymentReference = `MC-${crypto.randomUUID()}`;
  try {
    const user = await auth.findUserById(req.customerId);
    if (!user) {
      return res.status(401).json({ error: 'Customer account could not be verified.' });
    }

    order = await db.createPayChanguOrder({
      userId: req.customerId,
      items: req.body && req.body.items,
      paymentReference
    });
    const customerNames = String(user.name || '').trim().split(/\s+/);
    const gatewayResponse = await fetch('https://api.paychangu.com/payment', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json'
      },
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({
        amount: String(order.totalAmount),
        currency: 'MWK',
        tx_ref: paymentReference,
        first_name: customerNames.shift() || 'Customer',
        last_name: customerNames.join(' ') || ' ',
        email: user.email,
        callback_url: `${appOrigin}/payment.html`,
        return_url: `${appOrigin}/payment.html`,
        customization: {
          title: 'Mthunzi Creations',
          description: `Order ${order.id}`
        }
      })
    });
    const gatewayBody = await gatewayResponse.json().catch(() => ({}));
    const checkoutUrl = gatewayBody.data && gatewayBody.data.checkout_url;
    let checkoutHost = '';
    try {
      const checkoutPage = new URL(checkoutUrl);
      if (checkoutPage.protocol === 'https:') checkoutHost = checkoutPage.hostname;
    } catch (error) {
      checkoutHost = '';
    }
    if (!gatewayResponse.ok || gatewayBody.status !== 'success' || !/^([a-z0-9-]+\.)?paychangu\.com$/i.test(checkoutHost)) {
      console.error('PayChangu checkout initialization failed:', gatewayBody.message || gatewayResponse.status);
      await db.cancelPayChanguOrder(paymentReference);
      return res.status(502).json({ error: 'Unable to start PayChangu checkout. Please try again.' });
    }
    res.status(201).json({
      data: {
        checkoutUrl,
        orderId: order.id,
        totalAmount: order.totalAmount,
        paymentReference
      }
    });
  } catch (err) {
    if (order) {
      await db.cancelPayChanguOrder(paymentReference).catch(cancelError => {
        console.error('Unable to release stock after payment initialization failure:', cancelError.message || cancelError);
      });
    }
    if (err.code === 'INVALID_ORDER') {
      return res.status(400).json({ error: err.message });
    }
    if (err.code === 'OUT_OF_STOCK') {
      return res.status(409).json({ error: err.message });
    }
    console.error('PayChangu checkout initialization failed:', err.message || err);
    res.status(500).json({ error: 'Unable to start payment. Please try again.' });
  }
});

app.get('/api/payments/paychangu/verify', requireAuthenticatedCustomer, async (req, res) => {
  const secretKey = String(process.env.PAYCHANGU_SECRET_KEY || '').trim();
  if (!secretKey) {
    return res.status(503).json({ error: 'PayChangu payments are not configured.' });
  }
  const paymentReference = String(req.query.tx_ref || '').trim();
  if (!paymentReference) {
    return res.status(400).json({ error: 'Payment reference is required.' });
  }

  try {
    const order = await db.getPayChanguOrder(paymentReference);
    if (!order || Number(order.user_id) !== req.customerId) {
      return res.status(404).json({ error: 'Payment order was not found.' });
    }
    if (order.payment_status !== 'paid') {
      const gatewayResponse = await fetch(`https://api.paychangu.com/verify-payment/${encodeURIComponent(paymentReference)}`, {
        headers: { Accept: 'application/json', Authorization: `Bearer ${secretKey}` },
        signal: AbortSignal.timeout(20000)
      });
      const gatewayBody = await gatewayResponse.json().catch(() => ({}));
      if (!gatewayResponse.ok) {
        return res.status(502).json({ error: 'Unable to verify payment with PayChangu.' });
      }
      const gatewayPaymentStatus = String(gatewayBody && gatewayBody.data && gatewayBody.data.status || '').toLowerCase();
      if (['failed', 'cancelled', 'canceled'].includes(gatewayPaymentStatus)) {
        await db.cancelPayChanguOrder(paymentReference);
        return res.status(202).json({ data: { paid: false, status: gatewayPaymentStatus } });
      }
      if (!isMatchingPayChanguPayment(gatewayBody, order)) {
        return res.status(202).json({ data: { paid: false, status: order.payment_status } });
      }
      const updated = await db.markPayChanguOrderPaid(paymentReference);
      if (!updated) {
        const latestOrder = await db.getPayChanguOrder(paymentReference);
        if (!latestOrder || latestOrder.payment_status !== 'paid') {
          return res.status(202).json({ data: { paid: false, status: latestOrder && latestOrder.payment_status || 'failed' } });
        }
      }
    }

    res.json({
      data: {
        paid: true,
        orderId: order.id,
        totalAmount: Number(order.total_amount),
        paymentMethod: 'PayChangu'
      }
    });
  } catch (err) {
    console.error('PayChangu payment verification failed:', err.message || err);
    res.status(500).json({ error: 'Unable to verify payment. Please try again.' });
  }
});

app.post('/api/payments/paychangu/webhook', async (req, res) => {
  const webhookSecret = String(process.env.PAYCHANGU_WEBHOOK_SECRET || '').trim();
  if (!webhookSecret) {
    return res.status(503).json({ error: 'PayChangu webhooks are not configured.' });
  }
  if (!verifyPayChanguWebhookSignature(req.rawBody, req.get('signature'), webhookSecret)) {
    return res.status(401).json({ error: 'Invalid PayChangu webhook signature.' });
  }
  const paymentReference = String(req.body && (req.body.tx_ref || req.body.data && req.body.data.tx_ref) || '').trim();
  if (!paymentReference) {
    return res.status(400).json({ error: 'Payment reference is missing from the webhook.' });
  }

  try {
    const order = await db.getPayChanguOrder(paymentReference);
    if (!order || order.payment_status !== 'pending') {
      return res.sendStatus(200);
    }
    const secretKey = String(process.env.PAYCHANGU_SECRET_KEY || '').trim();
    if (!secretKey) {
      return res.status(503).json({ error: 'PayChangu payments are not configured.' });
    }
    const gatewayResponse = await fetch(`https://api.paychangu.com/verify-payment/${encodeURIComponent(paymentReference)}`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${secretKey}` },
      signal: AbortSignal.timeout(20000)
    });
    const gatewayBody = await gatewayResponse.json().catch(() => ({}));
    if (!gatewayResponse.ok) {
      return res.status(502).json({ error: 'Unable to verify webhook transaction with PayChangu.' });
    }
    if (isMatchingPayChanguPayment(gatewayBody, order)) {
      await db.markPayChanguOrderPaid(paymentReference);
    }
    return res.sendStatus(200);
  } catch (err) {
    console.error('PayChangu webhook processing failed:', err.message || err);
    return res.status(500).json({ error: 'Unable to process PayChangu webhook.' });
  }
});

app.post('/api/admin/products', async (req, res) => {
  try {
    const payload = await normalizeProductPayload(req.body);
    const product = await db.createProduct(payload);
    res.status(201).json({ data: product });
  } catch (err) {
    console.error(err);
    const imageErrorResponse = handleProductImageError(err, res);
    if (imageErrorResponse) return imageErrorResponse;
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A product with that name already exists.' });
    }
    res.status(500).json({ error: 'Unable to create product.' });
  }
});

app.delete('/api/admin/products/:id', async (req, res) => {
  try {
    const deleted = await db.deleteProduct(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Product not found.' });
    }
    res.json({ data: { deleted: true } });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Unable to delete product.' });
  }
});

app.patch('/api/admin/products/:id', async (req, res) => {
  try {
    const payload = await normalizeProductPayload(req.body);
    const product = await db.updateProduct(req.params.id, payload);
    if (!product) {
      return res.status(404).json({ error: 'Product not found.' });
    }
    res.json({ data: product });
  } catch (err) {
    console.error(err);
    const imageErrorResponse = handleProductImageError(err, res);
    if (imageErrorResponse) return imageErrorResponse;
    res.status(500).json({ error: 'Unable to update product.' });
  }
});

app.post('/api/contact', async (req, res) => {
  try {
    const { name, email, subject, body } = req.body;
    if (!name || !email || !subject || !body) {
      return res.status(400).json({ error: 'All fields are required.' });
    }
    const message = await db.createMessage({ name, email, subject, body });
    res.status(201).json({ data: message });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Unable to send message.' });
  }
});

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

app.get('/api/site-settings', async (req, res) => {
  try {
    res.json({ data: await getSiteSettings() });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Unable to load site settings.' });
  }
});

app.get('/api/categories', async (req, res) => {
  try {
    const settings = await getSiteSettings();
    res.json({ data: settings.categories || [] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Unable to load categories.' });
  }
});

app.post('/api/admin/categories', async (req, res) => {
  try {
    const name = String(req.body && req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Category name is required.' });
    const current = await getSiteSettings();
    const categories = normalizeCategories(current.categories);
    const exists = categories.some(category => category.name.toLowerCase() === name.toLowerCase());
    if (exists) return res.status(409).json({ error: 'Category already exists.' });
    const nextCategory = normalizeCategory(name);
    if (!nextCategory) return res.status(400).json({ error: 'Category name is invalid.' });
    const next = await saveSiteSettings({ ...current, categories: [...categories, nextCategory] });
    res.status(201).json({ data: next.categories });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Unable to create category.' });
  }
});

app.patch('/api/admin/categories/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const name = String(req.body && req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Category name is required.' });
    const current = await getSiteSettings();
    const categories = normalizeCategories(current.categories);
    const existingIndex = categories.findIndex(category => category.id === id);
    if (existingIndex === -1) return res.status(404).json({ error: 'Category not found.' });
    const nextCategory = normalizeCategory(name);
    if (!nextCategory) return res.status(400).json({ error: 'Category name is invalid.' });
    const duplicate = categories.some(category => category.id !== id && category.name.toLowerCase() === name.toLowerCase());
    if (duplicate) return res.status(409).json({ error: 'Category already exists.' });
    categories[existingIndex] = { ...categories[existingIndex], ...nextCategory };
    const next = await saveSiteSettings({ ...current, categories });
    res.json({ data: next.categories });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Unable to update category.' });
  }
});

app.delete('/api/admin/categories/:id', async (req, res) => {
  try {
    const id = req.params.id;
    const current = await getSiteSettings();
    const categories = normalizeCategories(current.categories);
    const nextCategories = categories.filter(category => category.id !== id);
    if (nextCategories.length === categories.length) return res.status(404).json({ error: 'Category not found.' });
    const next = await saveSiteSettings({ ...current, categories: nextCategories });
    res.json({ data: next.categories });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Unable to delete category.' });
  }
});

app.put('/api/admin/site-settings', async (req, res) => {
  try {
    const current = await getSiteSettings();
    const nextSettings = { ...current, ...req.body };
    if (req.body && req.body.aboutPage && typeof req.body.aboutPage === 'object') {
      const aboutPage = { ...req.body.aboutPage };
      const imageFields = ['heroImage', 'profileImage', 'profileDetailImage', 'visionImage'];
      const maxBytes = Number(process.env.MAX_ABOUT_IMAGE_BYTES || 5 * 1024 * 1024);
      for (const field of imageFields) {
        if (typeof aboutPage[field] === 'string' && aboutPage[field].startsWith('data:image/')) {
          aboutPage[field] = await uploadImageDataUrl(aboutPage[field], 'mthunzi/about', maxBytes, ['jpeg', 'jpg', 'png', 'webp'], 1800);
        }
      }
      nextSettings.aboutPage = aboutPage;
    }
    const next = await saveSiteSettings(nextSettings);
    res.json({ data: next });
  } catch (err) {
    if (handleProductImageError(err, res)) return;
    console.error(err);
    res.status(500).json({ error: 'Unable to save site settings.' });
  }
});

app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'Route not found.' });
  }
  res.sendFile(path.join(__dirname, '..', 'frontend', 'index.html'));
});
