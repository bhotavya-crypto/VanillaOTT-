import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const TRIAL_DAYS = 20;
export const DAY_MS = 24 * 60 * 60 * 1000;

export const PLANS = {
  basic: {
    id: 'basic',
    name: 'Monthly Basic Plan',
    monthlyPaise: 9900,
    quarterlyPaise: 24900,
    annualPaise: 79900,
    monthlyDays: 30,
    quarterlyDays: 90,
    annualDays: 365,
    perk: 'Mobile & Web HD Streaming, Ad-free.',
  },
  quarterly: {
    id: 'quarterly',
    name: 'Quarterly Value Plan',
    monthlyPaise: 24900,
    quarterlyPaise: 24900,
    annualPaise: 79900,
    monthlyDays: 90,
    quarterlyDays: 90,
    annualDays: 365,
    perk: 'Full HD, 2 Devices, Download offline.',
  },
  indie: {
    id: 'indie',
    name: 'Indie',
    monthlyPaise: 9900,
    quarterlyPaise: 24900,
    annualPaise: 79900,
    monthlyDays: 30,
    quarterlyDays: 90,
    annualDays: 365,
    perk: 'All Premium titles in 1080p Full HD across 2 devices.',
  },
  cinema: {
    id: 'cinema',
    name: 'Cinema',
    monthlyPaise: 19900,
    quarterlyPaise: 49900,
    annualPaise: 149900,
    monthlyDays: 30,
    quarterlyDays: 90,
    annualDays: 365,
    perk: '4K HDR streaming, offline downloads, and 4 screens.',
  },
};

export function splitGstInclusivePaise(totalPaise) {
  const total = Math.max(0, Math.round(Number(totalPaise) || 0));
  const taxablePaise = Math.round(total / 1.18);
  const gstPaise = Math.max(0, total - taxablePaise);
  return { taxablePaise, gstPaise, totalPaise: total };
}

let cachedFbConfig = null;
let cachedSaToken = null;

export function getFirebaseConfig() {
  if (cachedFbConfig) return cachedFbConfig;
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(process.cwd(), 'dist/firebase-applet-config.json'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      cachedFbConfig = JSON.parse(fs.readFileSync(p, 'utf8'));
      return cachedFbConfig;
    }
  }
  return {
    projectId: process.env.FIREBASE_PROJECT_ID || 'muvlinet',
    firestoreDatabaseId: process.env.FIREBASE_DATABASE_ID || '(default)',
    apiKey: process.env.FIREBASE_WEB_API_KEY || '',
  };
}

export function getRtdbUrl() {
  const raw = (process.env.FIREBASE_DATABASE_URL || '').trim();
  return raw ? raw.replace(/\/+$/, '') : '';
}

export function getFirestoreBaseUrl() {
  const cfg = getFirebaseConfig();
  const projectId = cfg.projectId || process.env.FIREBASE_PROJECT_ID;
  const dbId = cfg.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents`;
}

export function formatRupeesFromPaise(paise) {
  const n = Math.max(0, Math.round(Number(paise) || 0));
  if (n % 100 === 0) return `₹${n / 100}`;
  return `₹${(n / 100).toFixed(2)}`;
}

export function sanitizeCouponCode(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32);
}

export function sanitizePlanId(raw) {
  if (raw === 'cinema' || raw === 'indie' || raw === 'quarterly' || raw === 'basic') return raw;
  return 'basic';
}

export function sanitizeBilling(raw) {
  if (raw === 'annual' || raw === 'quarterly' || raw === 'monthly') return raw;
  return 'monthly';
}

function getPlanAmountAndDays(plan, billing) {
  if (plan.id === 'quarterly') {
    return { basePaise: plan.quarterlyPaise, days: plan.quarterlyDays };
  }
  if (billing === 'annual') {
    return { basePaise: plan.annualPaise, days: plan.annualDays };
  }
  if (billing === 'quarterly') {
    return { basePaise: plan.quarterlyPaise, days: plan.quarterlyDays };
  }
  return { basePaise: plan.monthlyPaise, days: plan.monthlyDays };
}

export function applyCors(req, res, allowedMethods = 'POST, OPTIONS') {
  const origin = req.headers?.origin || '';
  const host = req.headers?.['x-forwarded-host'] || req.headers?.host || '';
  const appUrl = (process.env.APP_URL || '').trim();

  if (origin) {
    let allowed = false;
    try {
      const parsedOrigin = new URL(origin);
      if (host && parsedOrigin.host === host) allowed = true;
      if (appUrl && new URL(appUrl).origin === parsedOrigin.origin) allowed = true;
      if (parsedOrigin.hostname === 'localhost' || parsedOrigin.hostname === '127.0.0.1') allowed = true;
    } catch {
      allowed = false;
    }
    if (allowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
  }

  res.setHeader('Access-Control-Allow-Methods', allowedMethods);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
}

export function sendJson(res, status, payload) {
  res.statusCode = status;
  res.end(JSON.stringify(payload));
}

export async function readJsonBody(req, maxBytes = 65536) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > maxBytes) {
      throw Object.assign(new Error('Payload too large'), { status: 413 });
    }
    return req.body ? JSON.parse(req.body) : {};
  }
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        req.destroy?.();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function base64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

let cachedAdminApp = null;
let adminInitAttempted = false;

export function parseServiceAccount() {
  const rawSa = (process.env.FIREBASE_SERVICE_ACCOUNT || process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!rawSa) return null;
  try {
    const parsed = JSON.parse(rawSa);
    if (!parsed || typeof parsed !== 'object' || !parsed.client_email || !parsed.private_key) {
      return null;
    }
    return {
      ...parsed,
      private_key: String(parsed.private_key).replace(/\\n/g, '\n'),
    };
  } catch {
    return null;
  }
}

export function hasServiceAccount() {
  return Boolean(parseServiceAccount());
}

/**
 * Lazy, cold-start-safe Firebase Admin SDK initializer.
 * Never throws at module import time when credentials or package are absent.
 */
export async function getFirebaseAdminApp() {
  if (cachedAdminApp) return cachedAdminApp;
  if (adminInitAttempted) return null;
  adminInitAttempted = true;

  const sa = parseServiceAccount();
  if (!sa) return null;

  try {
    const adminAppMod = await import('firebase-admin/app');
    const apps = adminAppMod.getApps();
    if (apps.length > 0) {
      cachedAdminApp = apps[0];
      return cachedAdminApp;
    }
    const cfg = getFirebaseConfig();
    const rtdbUrl = getRtdbUrl();
    cachedAdminApp = adminAppMod.initializeApp({
      credential: adminAppMod.cert(sa),
      projectId: sa.project_id || cfg.projectId || process.env.FIREBASE_PROJECT_ID,
      ...(rtdbUrl ? { databaseURL: rtdbUrl } : {}),
    });
    return cachedAdminApp;
  } catch {
    // Package not installed locally or initialization declined — REST helper handles requests cleanly.
    return null;
  }
}

export async function getServiceAccountToken() {
  const sa = parseServiceAccount();
  if (!sa) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (cachedSaToken && cachedSaToken.expiresAt - 300 > nowSec) {
    return cachedSaToken.token;
  }

  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  const signingInput = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = signer
    .sign(String(sa.private_key).replace(/\\n/g, '\n'))
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  const jwt = `${signingInput}.${signature}`;
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });

  if (!tokenRes.ok) {
    throw Object.assign(new Error('Failed to obtain Google OAuth token for server write'), { status: 500 });
  }

  const tokenData = await tokenRes.json();
  cachedSaToken = {
    token: tokenData.access_token,
    expiresAt: nowSec + Number(tokenData.expires_in || 3600),
  };
  return cachedSaToken.token;
}

export async function verifyFirebaseIdToken(req) {
  const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    throw Object.assign(new Error('Authentication required. Please sign in with Google.'), { status: 401 });
  }
  const idToken = authHeader.slice(7).trim();
  if (!idToken) {
    throw Object.assign(new Error('Missing authentication token.'), { status: 401 });
  }

  const cfg = getFirebaseConfig();
  const apiKey = process.env.FIREBASE_WEB_API_KEY || cfg.apiKey;
  if (!apiKey) {
    throw Object.assign(new Error('Firebase API key not configured on server.'), { status: 500 });
  }

  const lookupRes = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    }
  );

  if (!lookupRes.ok) {
    throw Object.assign(new Error('Invalid or expired session. Please sign in again.'), { status: 401 });
  }

  const data = await lookupRes.json();
  const user = data?.users?.[0];
  if (!user || !user.localId) {
    throw Object.assign(new Error('Invalid user session.'), { status: 401 });
  }
  if (!user.emailVerified) {
    throw Object.assign(new Error('Please verify your email address before continuing.'), { status: 403 });
  }

  return {
    uid: user.localId,
    email: user.email || '',
    displayName: user.displayName || '',
    emailVerified: Boolean(user.emailVerified),
    idToken,
  };
}

// ---------- Firestore REST value decoders ----------
function fromFsValue(v) {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fromFsValue);
  if ('mapValue' in v) return fromFsFields(v.mapValue.fields || {});
  return undefined;
}

function fromFsFields(fields = {}) {
  const out = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = fromFsValue(v);
  }
  return out;
}

function toFsValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') {
    if (Number.isInteger(v)) return { integerValue: String(v) };
    return { doubleValue: v };
  }
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFsValue) } };
  if (typeof v === 'object') {
    const fields = {};
    for (const [k, val] of Object.entries(v)) fields[k] = toFsValue(val);
    return { mapValue: { fields } };
  }
  return { stringValue: String(v) };
}

async function getDbAuthHeader(callerIdToken, forRtdb = false) {
  if (forRtdb) {
    const saToken = await getServiceAccountToken();
    if (saToken) return { headers: { Authorization: `Bearer ${saToken}` }, query: '' };
    if (process.env.FIREBASE_DATABASE_SECRET) {
      return { headers: {}, query: `?auth=${encodeURIComponent(process.env.FIREBASE_DATABASE_SECRET)}` };
    }
    return { headers: {}, query: callerIdToken ? `?auth=${encodeURIComponent(callerIdToken)}` : '' };
  }
  const saToken = await getServiceAccountToken();
  if (saToken) return { Authorization: `Bearer ${saToken}` };
  if (callerIdToken) return { Authorization: `Bearer ${callerIdToken}` };
  return {};
}

// ---------- Coupon read/validate/increment ----------
export async function fetchCoupon(code, callerIdToken) {
  const safeCode = sanitizeCouponCode(code);
  if (safeCode.length < 3) return null;

  const rtdbUrl = getRtdbUrl();
  if (rtdbUrl) {
    const auth = await getDbAuthHeader(callerIdToken, true);
    const res = await fetch(`${rtdbUrl}/coupons/${encodeURIComponent(safeCode)}.json${auth.query}`, {
      headers: auth.headers,
    });
    if (res.ok) {
      const data = await res.json();
      if (data && typeof data === 'object') return { ...data, code: data.code || safeCode, source: 'rtdb' };
    }
  }

  // Fallback / primary read from provisioned Cloud Firestore
  const fsBase = getFirestoreBaseUrl();
  const headers = await getDbAuthHeader(callerIdToken, false);
  const res = await fetch(`${fsBase}/coupons/${encodeURIComponent(safeCode)}`, { headers });
  if (res.ok) {
    const doc = await res.json();
    const fields = fromFsFields(doc.fields || {});
    if (fields.code) {
      return { ...fields, source: 'firestore', docPath: doc.name, updateTime: doc.updateTime };
    }
  }
  return null;
}

export function validateCouponForPlan(coupon, planId, billing = 'monthly') {
  const plan = PLANS[sanitizePlanId(planId)];
  const safeBilling = sanitizeBilling(billing);
  const { basePaise } = getPlanAmountAndDays(plan, safeBilling);

  if (!coupon) {
    return { valid: false, message: 'Coupon code not found or inactive.' };
  }
  if (coupon.active !== true) {
    return { valid: false, message: `Coupon ${coupon.code} is currently paused.` };
  }

  const expiryStr = String(coupon.expiry || '');
  if (expiryStr) {
    const expMs = Date.parse(`${expiryStr}T23:59:59+05:30`);
    if (Number.isFinite(expMs) && expMs < Date.now()) {
      return { valid: false, message: `Coupon ${coupon.code} has expired.` };
    }
  }

  const maxUses = Number(coupon.maxUses || 0);
  const used = Number(coupon.used || 0);
  if (maxUses > 0 && used >= maxUses) {
    return { valid: false, message: `Coupon ${coupon.code} has reached its usage limit.` };
  }

  const targetPlan = String(coupon.plan || 'All');
  if (targetPlan !== 'All' && targetPlan.toLowerCase() !== plan.id.toLowerCase()) {
    return { valid: false, message: `Coupon ${coupon.code} applies only to the ${targetPlan} plan.` };
  }

  let discountPaise = 0;
  const val = Number(coupon.value || 0);
  if (coupon.type === 'percent') {
    discountPaise = Math.round((basePaise * Math.min(100, Math.max(0, val))) / 100);
  } else {
    discountPaise = Math.round(Math.max(0, val) * 100);
  }

  // Razorpay requires minimum 100 paise (₹1) for an order
  const finalPaise = Math.max(100, basePaise - discountPaise);
  const appliedDiscountPaise = Math.max(0, basePaise - finalPaise);
  const gst = splitGstInclusivePaise(finalPaise);

  return {
    valid: true,
    code: coupon.code,
    type: coupon.type,
    value: val,
    plan: targetPlan,
    basePaise,
    discountPaise: appliedDiscountPaise,
    taxablePaise: gst.taxablePaise,
    gstPaise: gst.gstPaise,
    finalPaise,
    baseDisplay: formatRupeesFromPaise(basePaise),
    discountDisplay: formatRupeesFromPaise(appliedDiscountPaise),
    taxableDisplay: formatRupeesFromPaise(gst.taxablePaise),
    gstDisplay: formatRupeesFromPaise(gst.gstPaise),
    finalDisplay: formatRupeesFromPaise(finalPaise),
    message:
      coupon.type === 'percent'
        ? `${coupon.code} applied — ${val}% off (${formatRupeesFromPaise(appliedDiscountPaise)} saved)!`
        : `${coupon.code} applied — ${formatRupeesFromPaise(appliedDiscountPaise)} off!`,
  };
}

export function calculateBasePricing(planId, billing = 'monthly') {
  const plan = PLANS[sanitizePlanId(planId)];
  const safeBilling = sanitizeBilling(billing);
  const { basePaise, days } = getPlanAmountAndDays(plan, safeBilling);
  const gst = splitGstInclusivePaise(basePaise);
  return {
    plan,
    billing: safeBilling,
    basePaise,
    discountPaise: 0,
    taxablePaise: gst.taxablePaise,
    gstPaise: gst.gstPaise,
    finalPaise: basePaise,
    baseDisplay: formatRupeesFromPaise(basePaise),
    discountDisplay: '₹0',
    taxableDisplay: formatRupeesFromPaise(gst.taxablePaise),
    gstDisplay: formatRupeesFromPaise(gst.gstPaise),
    finalDisplay: formatRupeesFromPaise(basePaise),
    days,
  };
}

// ---------- User profile & atomic mutations ----------
export async function fetchUserProfile(uid, callerIdToken) {
  const rtdbUrl = getRtdbUrl();
  if (rtdbUrl && (hasServiceAccount() || process.env.FIREBASE_DATABASE_SECRET)) {
    const auth = await getDbAuthHeader(callerIdToken, true);
    const res = await fetch(`${rtdbUrl}/users/${encodeURIComponent(uid)}.json${auth.query}`, {
      headers: auth.headers,
    });
    if (res.ok) {
      const data = await res.json();
      if (data && typeof data === 'object') {
        const sub = data.subscription || {};
        return {
          source: 'rtdb',
          userId: uid,
          displayName: data.displayName || 'Viewer',
          subscriptionStatus: sub.status || data.subscriptionStatus || 'inactive',
          planId: sub.planId || data.planId || 'free',
          billing: sub.billing || data.billing || 'monthly',
          validUntil: Number(sub.validUntil ?? data.validUntil ?? 0),
          trialUsed: Boolean(sub.trialUsed ?? data.trialUsed ?? false),
          lastOrderId: sub.lastOrderId || data.lastOrderId || '',
        };
      }
    }
  }

  const fsBase = getFirestoreBaseUrl();
  const headers = await getDbAuthHeader(callerIdToken, false);
  const res = await fetch(`${fsBase}/users/${encodeURIComponent(uid)}`, { headers });
  if (!res.ok) {
    return null;
  }
  const doc = await res.json();
  return {
    source: 'firestore',
    updateTime: doc.updateTime,
    ...fromFsFields(doc.fields || {}),
  };
}

export async function activateTrialInDb(authUser, planId, billing) {
  const safePlan = sanitizePlanId(planId);
  const safeBilling = sanitizeBilling(billing);
  const now = Date.now();
  const validUntil = now + TRIAL_DAYS * DAY_MS;

  const profile = await fetchUserProfile(authUser.uid, authUser.idToken);
  if (profile?.trialUsed === true) {
    throw Object.assign(new Error('You have already claimed your one-time 20-day free trial.'), { status: 409 });
  }
  if (profile && profile.subscriptionStatus && profile.subscriptionStatus !== 'inactive') {
    throw Object.assign(new Error('Free trial is available only for accounts without a prior pass or trial.'), { status: 409 });
  }

  // Update Firestore atomically using updateTime precondition (works with user ID token or service account)
  const fsBase = getFirestoreBaseUrl();
  const headers = {
    ...(await getDbAuthHeader(authUser.idToken, false)),
    'Content-Type': 'application/json',
  };
  const cfg = getFirebaseConfig();
  const projectId = cfg.projectId || process.env.FIREBASE_PROJECT_ID;
  const dbId = cfg.firestoreDatabaseId || '(default)';
  const docName = `projects/${projectId}/databases/${dbId}/documents/users/${authUser.uid}`;

  const fsFields = {
    subscriptionStatus: toFsValue('trial'),
    planId: toFsValue(safePlan),
    billing: toFsValue(safeBilling),
    validUntil: toFsValue(validUntil),
    trialUsed: toFsValue(true),
  };

  if (profile?.source === 'firestore' && profile.updateTime) {
    const commitRes = await fetch(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents:commit`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          writes: [
            {
              update: { name: docName, fields: fsFields },
              updateMask: { fieldPaths: Object.keys(fsFields) },
              updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
              currentDocument: { updateTime: profile.updateTime },
            },
          ],
        }),
      }
    );
    if (!commitRes.ok) {
      const errText = await commitRes.text();
      if (commitRes.status === 412 || errText.includes('FAILED_PRECONDITION')) {
        throw Object.assign(new Error('Trial activation conflict. Please refresh and try again.'), { status: 409 });
      }
      throw Object.assign(new Error(`Unable to activate trial: ${commitRes.status}`), { status: 500 });
    }
  } else {
    // Create profile doc directly as trial? No — rules require creating as inactive first, then updating to trial
    const createRes = await fetch(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents:commit`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          writes: [
            {
              update: {
                name: docName,
                fields: {
                  userId: toFsValue(authUser.uid),
                  displayName: toFsValue((authUser.displayName || authUser.email?.split('@')[0] || 'Viewer').slice(0, 100)),
                  subscriptionStatus: toFsValue('inactive'),
                  planId: toFsValue('free'),
                  billing: toFsValue('monthly'),
                  validUntil: toFsValue(0),
                  trialUsed: toFsValue(false),
                },
              },
              updateTransforms: [
                { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
                { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
              ],
              currentDocument: { exists: false },
            },
          ],
        }),
      }
    );
    if (!createRes.ok) {
      throw Object.assign(new Error('Please wait a moment for your profile to finish loading and retry.'), { status: 409 });
    }
    const updRes = await fetch(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents:commit`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          writes: [
            {
              update: { name: docName, fields: fsFields },
              updateMask: { fieldPaths: Object.keys(fsFields) },
              updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
            },
          ],
        }),
      }
    );
    if (!updRes.ok) {
      throw Object.assign(new Error('Could not complete trial activation.'), { status: 500 });
    }
  }

  // Mirror to RTDB when configured with server credentials
  const rtdbUrl = getRtdbUrl();
  if (rtdbUrl && (hasServiceAccount() || process.env.FIREBASE_DATABASE_SECRET)) {
    const rtdbAuth = await getDbAuthHeader(null, true);
    await fetch(`${rtdbUrl}/users/${encodeURIComponent(authUser.uid)}/subscription.json${rtdbAuth.query}`, {
      method: 'PATCH',
      headers: { ...rtdbAuth.headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: 'trial',
        planId: safePlan,
        billing: safeBilling,
        validUntil,
        trialUsed: true,
        updatedAt: now,
      }),
    });
  }

  return { subscriptionStatus: 'trial', planId: safePlan, billing: safeBilling, validUntil, trialUsed: true };
}

export async function activatePaidSubscriptionAndIncrementCoupon({
  uid,
  planId,
  billing,
  orderId,
  couponCode,
  days,
}) {
  const safePlan = sanitizePlanId(planId);
  const safeBilling = sanitizeBilling(billing);
  const now = Date.now();
  const validUntil = now + Number(days || 30) * DAY_MS;

  const rtdbUrl = getRtdbUrl();
  const hasPrivilegedCreds = hasServiceAccount() || Boolean(process.env.FIREBASE_DATABASE_SECRET);

  if (!hasPrivilegedCreds) {
    throw Object.assign(
      new Error('Payment signature verified, but FIREBASE_SERVICE_ACCOUNT is not configured (or invalid JSON) on the server.'),
      { status: 503 }
    );
  }

  // 1) Update Cloud Firestore atomically (subscription + coupon increment in one commit!)
  if (hasServiceAccount()) {
    const saToken = await getServiceAccountToken();
    const cfg = getFirebaseConfig();
    const projectId = cfg.projectId || process.env.FIREBASE_PROJECT_ID;
    const dbId = cfg.firestoreDatabaseId || '(default)';
    const userDocName = `projects/${projectId}/databases/${dbId}/documents/users/${uid}`;

    const writes = [
      {
        update: {
          name: userDocName,
          fields: {
            subscriptionStatus: toFsValue('active'),
            planId: toFsValue(safePlan),
            billing: toFsValue(safeBilling),
            validUntil: toFsValue(validUntil),
            lastOrderId: toFsValue(orderId),
          },
        },
        updateMask: {
          fieldPaths: ['subscriptionStatus', 'planId', 'billing', 'validUntil', 'lastOrderId'],
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      },
    ];

    const safeCoupon = sanitizeCouponCode(couponCode);
    if (safeCoupon.length >= 3) {
      writes.push({
        transform: {
          document: `projects/${projectId}/databases/${dbId}/documents/coupons/${safeCoupon}`,
          fieldTransforms: [
            { fieldPath: 'used', increment: { integerValue: '1' } },
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ],
        },
      });
    }

    const commitRes = await fetch(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents:commit`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${saToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ writes }),
      }
    );

    if (!commitRes.ok) {
      throw Object.assign(new Error(`Failed to persist paid subscription (${commitRes.status}).`), { status: 500 });
    }
  }

  // 2) Update RTDB atomically if FIREBASE_DATABASE_URL is configured
  if (rtdbUrl) {
    const rtdbAuth = await getDbAuthHeader(null, true);
    await fetch(`${rtdbUrl}/users/${encodeURIComponent(uid)}/subscription.json${rtdbAuth.query}`, {
      method: 'PATCH',
      headers: { ...rtdbAuth.headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: 'active',
        planId: safePlan,
        billing: safeBilling,
        validUntil,
        lastOrderId: orderId,
        updatedAt: now,
      }),
    });

    const safeCoupon = sanitizeCouponCode(couponCode);
    if (safeCoupon.length >= 3) {
      // Atomic ETag retry loop (up to 3 attempts) for coupon usage count
      for (let attempt = 0; attempt < 3; attempt++) {
        const getRes = await fetch(`${rtdbUrl}/coupons/${encodeURIComponent(safeCoupon)}/used.json${rtdbAuth.query}`, {
          headers: { ...rtdbAuth.headers, 'X-Firebase-ETag': 'true' },
        });
        if (!getRes.ok) break;
        const etag = getRes.headers.get('etag');
        const currentUsed = Number(await getRes.json()) || 0;
        const putRes = await fetch(`${rtdbUrl}/coupons/${encodeURIComponent(safeCoupon)}/used.json${rtdbAuth.query}`, {
          method: 'PUT',
          headers: {
            ...rtdbAuth.headers,
            'Content-Type': 'application/json',
            ...(etag ? { 'if-match': etag } : {}),
          },
          body: JSON.stringify(currentUsed + 1),
        });
        if (putRes.ok) break;
      }
    }
  }

  return { subscriptionStatus: 'active', planId: safePlan, billing: safeBilling, validUntil };
}
