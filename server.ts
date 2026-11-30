import 'dotenv/config';
import crypto from 'crypto';
import dns from 'dns';
import express from 'express';
import fs from 'fs';
import https from 'https';
import nodemailer from 'nodemailer';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import { ALL_PRODUCTS } from './src/data/allProducts.js';
import {
  clearOrdersFromMongo,
  deleteBannerMediaFromMongo,
  deleteCustomBannerFromMongo,
  deleteCustomMenuItemFromMongo,
  deleteOrderFromMongo,
  deleteUserProfileFromMongo,
  fetchBannerMediaFromMongo,
  fetchCustomBannerFromMongo,
  fetchCustomMenuFromMongo,
  fetchOrdersFromMongo,
  fetchUserProfilesFromMongo,
  findUserProfileByEmailFromMongo,
  findUserProfileByIdFromMongo,
  getMongoHealthStatus,
  initMongoConnection,
  isMongoConnected,
  MongoCustomBannerDoc,
  MongoUserProfileDoc,
  PublicUserProfileDoc,
  saveBannerMediaInMongo,
  toPublicUserProfile,
  updateOrderStatusInMongo,
  upsertCustomBannerInMongo,
  upsertCustomMenuItemsInMongo,
  upsertOrderInMongo,
  upsertUserProfileInMongo,
} from './src/server/mongoDb';

// Prefer IPv4 in container/Cloud Run environments where IPv6 routes to Google APIs can stall
dns.setDefaultResultOrder('ipv4first');

const isESM = typeof import.meta !== 'undefined' && typeof import.meta.url !== 'undefined';
const __filename = isESM ? fileURLToPath(import.meta.url) : '';
const __dirname = isESM ? path.dirname(__filename) : process.cwd();

function resolveCliArg(flag: string): string | undefined {
  const idx = process.argv.findIndex((a) => a === flag || a.startsWith(`${flag}=`));
  if (idx === -1) return undefined;
  const arg = process.argv[idx];
  return arg.includes('=') ? arg.split('=')[1] : process.argv[idx + 1];
}

function resolveServerPort(): number {
  const cliPort = Number(resolveCliArg('--port'));
  if (!Number.isNaN(cliPort) && cliPort > 0) return cliPort;
  const isCompiledServer =
    process.env.NODE_ENV === 'production' || Boolean(process.argv[1]?.endsWith('.cjs'));
  if (isCompiledServer && process.env.PORT) {
    const prodPort = Number(process.env.PORT);
    if (!Number.isNaN(prodPort) && prodPort > 0) return prodPort;
  }
  return 3000;
}

const app = express();
const PORT = resolveServerPort();
const HOST = resolveCliArg('--host') || '0.0.0.0';
let mongoInitPromise: Promise<void> | null = null;

// Increase request size limits for base64 image uploads
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// In-Memory & File-Backed Database State
let productsList = [...ALL_PRODUCTS];
let ordersList: any[] = [];
let customersList: any[] = [];

const CAFE_ORDERS_DB_FILE = path.join(process.cwd(), '.cafe-orders-db.json');

interface ServerCafeOrder {
  orderId: string;
  userId?: string;
  firebaseUid?: string;
  customerEmail?: string;
  customerName: string;
  customerPhone: string;
  orderType: 'delivery' | 'dine-in' | 'takeaway';
  tableOrAddress: string;
  items: Array<{ name: string; variant?: string; qty: number; price: number; total: number }>;
  itemSummary: string;
  subtotal: number;
  deliveryFee: number;
  grandTotal: number;
  status: 'pending' | 'confirmed';
  createdAt: string;
  dateKey: string;
  notes?: string;
}

function extractIndianTenDigitsServer(input: string): string {
  const trimmed = (input || '').trim();
  let stripped = trimmed;
  if (stripped.startsWith('+91')) {
    stripped = stripped.slice(3);
  } else if (stripped.startsWith('0091')) {
    stripped = stripped.slice(4);
  } else {
    const rawDigits = stripped.replace(/\D/g, '');
    if (rawDigits.length === 12 && rawDigits.startsWith('91')) {
      return rawDigits.slice(2, 12);
    }
  }
  return stripped.replace(/\D/g, '').slice(0, 10);
}

function getLocalDateKey(isoOrDate?: string | Date): string {
  const d = isoOrDate ? new Date(isoOrDate) : new Date();
  if (isNaN(d.getTime())) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  }
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
  } catch {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
}

function loadCafeOrdersFromDisk(): ServerCafeOrder[] {
  try {
    if (fs.existsSync(CAFE_ORDERS_DB_FILE)) {
      const raw = fs.readFileSync(CAFE_ORDERS_DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch (err) {
    console.warn('[CafeOrders] Failed to read orders DB:', err);
  }
  return [];
}

function saveCafeOrdersToDisk(list: ServerCafeOrder[]): void {
  try {
    fs.writeFileSync(CAFE_ORDERS_DB_FILE, JSON.stringify(list, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[CafeOrders] Failed to write orders DB:', err);
  }
}

let cafeOrdersList: ServerCafeOrder[] = loadCafeOrdersFromDisk();

/* -------------------------------------------
   API Endpoints (Fully Local / In-Memory)
   ------------------------------------------- */

// 0. Dynamic Google Sheet Menu endpoint & IPv4-first resilient fetcher
const GOOGLE_SHEET_MENU_URL = 'https://docs.google.com/spreadsheets/d/1qVLdRKkLlQHDKtC7iZr4O1E-wSpNAjXzEssM-Zsb4og/gviz/tq?tqx=out:json&sheet=Menudata';
const GOOGLE_APPS_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbxHl-grnqg64pbYukq0WnDK73opMdgZ8n1WP7bxcdx7xO0NXJBw7jJPSX_aEnQtfFGLqA/exec';
const SHEET_MENU_CACHE_FILE = path.join(process.cwd(), '.sheet-menu-cache.txt');

let cachedSheetMenuRawText: string = (() => {
  try {
    if (fs.existsSync(SHEET_MENU_CACHE_FILE)) {
      return fs.readFileSync(SHEET_MENU_CACHE_FILE, 'utf-8');
    }
  } catch {
    // ignore
  }
  return '';
})();
let cachedSheetMenuFetchedAt = 0;
let sheetRateLimitedUntil = 0;
let inFlightSheetMenuPromise: Promise<{ text: string; cacheStatus: string }> | null = null;
const SHEET_MENU_CACHE_TTL_MS = 60 * 1000;
const SHEET_RATE_LIMIT_COOLDOWN_MS = 3 * 60 * 1000;

function saveSheetMenuCache(rawText: string): void {
  cachedSheetMenuRawText = rawText;
  cachedSheetMenuFetchedAt = Date.now();
  try {
    fs.writeFileSync(SHEET_MENU_CACHE_FILE, rawText, 'utf-8');
  } catch {
    // ignore disk cache write errors
  }
}

function httpsRequestIpv4(
  targetUrl: string,
  options: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number },
  redirectsLeft = 5
): Promise<{ status: number; ok: boolean; text: string }> {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const req = https.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || 443,
        path: `${parsed.pathname}${parsed.search}`,
        method: options.method || 'GET',
        headers: options.headers || {},
        family: 4,
        timeout: options.timeoutMs ?? 15000,
      },
      (res) => {
        const status = res.statusCode || 0;
        const location = res.headers.location;
        if (location && [301, 302, 303, 307, 308].includes(status) && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(location, targetUrl).toString();
          const nextMethod = status === 303 || status === 302 || status === 301 ? 'GET' : options.method;
          httpsRequestIpv4(
            nextUrl,
            {
              method: nextMethod,
              headers: nextMethod === 'GET' ? {} : options.headers,
              body: nextMethod === 'GET' ? undefined : options.body,
              timeoutMs: options.timeoutMs,
            },
            redirectsLeft - 1
          )
            .then(resolve)
            .catch(reject);
          return;
        }

        const chunks: Buffer[] = [];
        res.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf-8');
          resolve({ status, ok: status >= 200 && status < 300, text });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`IPv4 HTTPS request timed out after ${options.timeoutMs ?? 15000}ms`));
    });
    req.on('error', reject);

    if (options.body) {
      req.write(options.body);
    }
    req.end();
  });
}

async function fetchTextWithIpv4Fallback(
  url: string,
  options: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number } = {}
): Promise<{ status: number; ok: boolean; text: string }> {
  const timeoutMs = options.timeoutMs ?? 15000;
  try {
    const response = await fetch(url, {
      method: options.method || 'GET',
      headers: options.headers,
      body: options.body,
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    return { status: response.status, ok: response.ok, text };
  } catch (fetchErr) {
    // Fallback to explicit IPv4 socket request if undici Happy Eyeballs/IPv6 stalled
    return await httpsRequestIpv4(url, { ...options, timeoutMs });
  }
}

async function getGoogleSheetMenuWithCache(forceRefresh = false): Promise<{ text: string; cacheStatus: string }> {
  const now = Date.now();

  if (cachedSheetMenuRawText) {
    if (now < sheetRateLimitedUntil) {
      return { text: cachedSheetMenuRawText, cacheStatus: 'cooldown-cache' };
    }
    if (!forceRefresh && cachedSheetMenuFetchedAt > 0 && now - cachedSheetMenuFetchedAt < SHEET_MENU_CACHE_TTL_MS) {
      return { text: cachedSheetMenuRawText, cacheStatus: 'fresh-cache' };
    }
  }

  if (inFlightSheetMenuPromise) {
    return inFlightSheetMenuPromise;
  }

  inFlightSheetMenuPromise = (async () => {
    try {
      const result = await fetchTextWithIpv4Fallback(GOOGLE_SHEET_MENU_URL, { timeoutMs: 15000 });
      if (result.status === 429) {
        sheetRateLimitedUntil = Date.now() + SHEET_RATE_LIMIT_COOLDOWN_MS;
        if (cachedSheetMenuRawText) {
          console.log('[Menu Proxy] Google Sheets rate-limited (429); serving cached menu during 3m cooldown.');
          return { text: cachedSheetMenuRawText, cacheStatus: 'rate-limit-fallback' };
        }
        throw new Error('Google Sheets rate limit reached (429)');
      }
      if (!result.ok) {
        throw new Error(`Google Sheets responded with status ${result.status}`);
      }
      if (result.text && result.text.includes('table')) {
        saveSheetMenuCache(result.text);
      }
      sheetRateLimitedUntil = 0;
      return { text: result.text, cacheStatus: 'live' };
    } catch (err: any) {
      if (cachedSheetMenuRawText) {
        console.log('[Menu Proxy] Serving cached menu fallback:', err?.message || err);
        return { text: cachedSheetMenuRawText, cacheStatus: 'fallback' };
      }
      throw err;
    } finally {
      inFlightSheetMenuPromise = null;
    }
  })();

  return inFlightSheetMenuPromise;
}

// 0a. Dynamic Google Sheet Menu endpoint (GViz)
app.get('/api/menu', async (req, res) => {
  try {
    const forceRefresh = req.query.refresh === 'true';
    const { text, cacheStatus } = await getGoogleSheetMenuWithCache(forceRefresh);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('X-Menu-Cache', cacheStatus);
    res.send(text);
  } catch (err: any) {
    console.warn('[Menu Proxy] Google Sheet menu unavailable:', err?.message || err);
    res.status(503).json({ error: err?.message || 'Google Sheet temporarily unreachable' });
  }
});

// 0b. Google Apps Script Live Menu & Stock endpoint
app.get('/api/apps-script/menu', async (req, res) => {
  try {
    const result = await fetchTextWithIpv4Fallback(GOOGLE_APPS_SCRIPT_URL, { timeoutMs: 15000 });
    if (!result.ok) {
      throw new Error(`Apps Script responded with status ${result.status}`);
    }
    const data = JSON.parse(result.text);
    res.json(data);
  } catch (err: any) {
    console.warn('[AppsScript Menu] Temporarily unavailable:', err?.message || err);
    res.status(503).json({ error: err?.message || 'Apps Script temporarily unreachable' });
  }
});

// 0c. Sync Order to Google Sheet (Deduct stock, update U/V/W customer/item/price and persist locally for Admin Panel)
app.post('/api/sync-sheet-order', async (req, res) => {
  try {
    const orderData = req.body;
    const orderId = String(orderData?.bill_no || orderData?.order_id || `FFC-${Date.now()}`);
    console.log('[AppsScript Sync] Syncing order to Google Sheet:', orderId);

    // Record order in Cafe Orders Admin DB (deduped by orderId)
    const existingIdx = cafeOrdersList.findIndex((o) => o.orderId === orderId);
    const createdAt = orderData?.timestamp || new Date().toISOString();
    const mappedItems = Array.isArray(orderData?.items)
      ? orderData.items.map((it: any) => ({
          name: String(it.item_name || it.name || 'Item'),
          variant: it.variant ? String(it.variant) : 'Standard',
          qty: Number(it.qty) || 1,
          price: Number(it.price) || 0,
          total: Number(it.total ?? (Number(it.price) || 0) * (Number(it.qty) || 1)),
        }))
      : [];

    const itemSummary =
      String(orderData?.itemname || '').trim() ||
      mappedItems
        .map((it: any) =>
          it.variant && it.variant !== 'Standard'
            ? `${it.name} (${it.variant}) x ${it.qty}`
            : `${it.name} x ${it.qty}`
        )
        .join(', ');

    const existingOrder = existingIdx !== -1 ? cafeOrdersList[existingIdx] : undefined;
    const newCafeOrder: ServerCafeOrder = {
      orderId,
      userId: orderData?.user_id
        ? String(orderData.user_id).trim()
        : existingOrder?.userId || '',
      firebaseUid: orderData?.firebase_uid
        ? String(orderData.firebase_uid).trim()
        : existingOrder?.firebaseUid || '',
      customerEmail: orderData?.customer_email
        ? String(orderData.customer_email).trim().toLowerCase()
        : existingOrder?.customerEmail || '',
      customerName: String(orderData?.customer_name || orderData?.coustomer_name || 'Guest'),
      customerPhone: String(orderData?.customer_phone || ''),
      orderType:
        orderData?.order_type === 'delivery' || orderData?.order_type === 'takeaway'
          ? orderData.order_type
          : 'dine-in',
      tableOrAddress: String(orderData?.table_or_address || ''),
      items: mappedItems,
      itemSummary,
      subtotal: Number(orderData?.subtotal ?? orderData?.grandtotal ?? 0),
      deliveryFee: Number(orderData?.delivery_fee ?? 0),
      grandTotal: Number(orderData?.grandtotal ?? 0),
      status: existingOrder ? existingOrder.status : 'pending',
      createdAt,
      dateKey:
        typeof orderData?.date_key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(orderData.date_key.trim())
          ? orderData.date_key.trim()
          : getLocalDateKey(createdAt),
      notes: orderData?.notes ? String(orderData.notes) : '',
    };

    if (existingIdx === -1) {
      cafeOrdersList.unshift(newCafeOrder);
    } else {
      cafeOrdersList[existingIdx] = { ...cafeOrdersList[existingIdx], ...newCafeOrder };
    }
    saveCafeOrdersToDisk(cafeOrdersList);
    upsertOrderInMongo(newCafeOrder).catch((mongoErr) => {
      console.warn('[MongoDB] Failed to persist order:', mongoErr?.message || mongoErr);
    });

    const scriptResponse = await fetchTextWithIpv4Fallback(GOOGLE_APPS_SCRIPT_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(orderData),
      timeoutMs: 15000,
    });

    const rawText = scriptResponse.text;
    let result: any = {};
    try {
      result = rawText ? JSON.parse(rawText) : {};
    } catch {
      result = { status: scriptResponse.ok ? 'success' : 'error', raw: rawText };
    }

    console.log('[AppsScript Sync] Response:', result);
    res.json({
      status: result.status || 'success',
      message: result.message || 'Data saved, stock deducted and all columns updated successfully',
      data: result,
      order: newCafeOrder,
    });
  } catch (err: any) {
    console.warn('[AppsScript Sync] Google Sheet sync timed out/failed (order already saved locally):', err?.message || err);
    res.status(200).json({
      status: 'partial',
      message: 'Order saved locally; Google Sheet sync will retry later.',
      error: err?.message || 'Google Sheet sync timed out',
    });
  }
});

// Health check (exposes non-sensitive MongoDB connection status)
app.get('/api/health', async (_req, res) => {
  if (mongoInitPromise) {
    await Promise.race([
      mongoInitPromise,
      new Promise<void>((resolve) => setTimeout(resolve, 4000)),
    ]);
  }
  res.json({
    status: 'ok',
    port: PORT,
    mongodb: getMongoHealthStatus(),
  });
});

// 0d. Admin Panel & Customer Profile: Get Cafe Orders (scoped to profile when userId/email query provided)
app.get('/api/cafe-orders', async (req, res) => {
  try {
    if (isMongoConnected()) {
      try {
        const mongoOrders = await fetchOrdersFromMongo();
        cafeOrdersList = mongoOrders;
      } catch (mongoErr: any) {
        console.warn('[MongoDB] Order read failed, serving cached list:', mongoErr?.message || mongoErr);
      }
    }

    const queryUserId = typeof req.query.userId === 'string' ? req.query.userId.trim() : '';
    const queryEmail = typeof req.query.email === 'string' ? req.query.email.trim().toLowerCase() : '';
    const queryPhone = typeof req.query.phone === 'string' ? extractIndianTenDigitsServer(req.query.phone) : '';
    const queryName = typeof req.query.name === 'string' ? req.query.name.trim().toLowerCase() : '';

    if (queryUserId || queryEmail) {
      const scopedOrders = cafeOrdersList.filter((o) => {
        const orderEmail = (o.customerEmail || '').trim().toLowerCase();
        const orderUserId = (o.userId || '').trim();
        if (orderUserId || orderEmail) {
          if (queryUserId && orderUserId && orderUserId === queryUserId) return true;
          if (queryEmail && orderEmail && orderEmail === queryEmail) return true;
          return false;
        }
        // Legacy orders without userId/customerEmail: require BOTH phone and exact name match
        const orderPhone = extractIndianTenDigitsServer(o.customerPhone || '');
        const orderName = (o.customerName || '').trim().toLowerCase();
        return Boolean(queryPhone && orderPhone === queryPhone && queryName && orderName === queryName);
      });
      return res.json({ orders: scopedOrders });
    }

    res.json({ orders: cafeOrdersList });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to load cafe orders' });
  }
});

// 0e. Admin Panel: Update Cafe Order Status (pending | confirmed)
app.patch('/api/cafe-orders/:orderId/status', async (req, res) => {
  try {
    const orderId = typeof req.params.orderId === 'string' ? req.params.orderId.trim() : '';
    const { status } = req.body || {};
    if (!orderId || orderId.length > 64) {
      return res.status(400).json({ error: 'Invalid order ID.' });
    }
    if (status !== 'pending' && status !== 'confirmed') {
      return res.status(400).json({ error: 'Invalid status. Must be pending or confirmed.' });
    }

    const idx = cafeOrdersList.findIndex((o) => o.orderId === orderId);
    if (idx === -1) {
      return res.status(404).json({ error: 'Order not found.' });
    }

    cafeOrdersList[idx].status = status;
    saveCafeOrdersToDisk(cafeOrdersList);
    if (isMongoConnected()) {
      await updateOrderStatusInMongo(orderId, status);
    }
    res.json({ success: true, order: cafeOrdersList[idx] });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update cafe order status' });
  }
});

// 0f. Admin Panel: Delete single Cafe Order from storage
app.delete('/api/cafe-orders/:orderId', async (req, res) => {
  try {
    const orderId = typeof req.params.orderId === 'string' ? req.params.orderId.trim() : '';
    if (!orderId || orderId.length > 64) {
      return res.status(400).json({ error: 'Invalid order ID.' });
    }
    const beforeCount = cafeOrdersList.length;
    cafeOrdersList = cafeOrdersList.filter((o) => o.orderId !== orderId);
    let deleted = cafeOrdersList.length < beforeCount;
    if (deleted) {
      saveCafeOrdersToDisk(cafeOrdersList);
    }
    if (isMongoConnected()) {
      const mongoDeleted = await deleteOrderFromMongo(orderId);
      deleted = deleted || mongoDeleted;
    }
    res.json({ success: true, deleted, remainingCount: cafeOrdersList.length });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to delete cafe order' });
  }
});

// 0g. Admin Panel: Clear Cafe Orders storage (all orders or specific dateKey)
app.delete('/api/cafe-orders', async (req, res) => {
  try {
    const dateKey = typeof req.query.dateKey === 'string' ? req.query.dateKey.trim() : '';
    if (dateKey && !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      return res.status(400).json({ error: 'Invalid dateKey format.' });
    }
    const beforeCount = cafeOrdersList.length;
    let matchedOrderIds: string[] = [];
    if (dateKey) {
      matchedOrderIds = cafeOrdersList
        .filter((o) => o.dateKey === dateKey || getLocalDateKey(o.createdAt) === dateKey)
        .map((o) => o.orderId);
      const matchedSet = new Set(matchedOrderIds);
      cafeOrdersList = cafeOrdersList.filter(
        (o) => !matchedSet.has(o.orderId) && o.dateKey !== dateKey && getLocalDateKey(o.createdAt) !== dateKey
      );
    } else {
      matchedOrderIds = cafeOrdersList.map((o) => o.orderId);
      cafeOrdersList = [];
    }
    saveCafeOrdersToDisk(cafeOrdersList);
    if (isMongoConnected()) {
      await clearOrdersFromMongo(dateKey || undefined, matchedOrderIds);
    }
    res.json({
      success: true,
      deletedCount: beforeCount - cafeOrdersList.length,
      remainingCount: cafeOrdersList.length,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to clear cafe orders storage' });
  }
});

// 0h. Owner Menu Excel Panel: Persistent Custom Menu Items Storage (.custom-menu-items.json)
const CUSTOM_MENU_DB_FILE = path.join(process.cwd(), '.custom-menu-items.json');

interface ServerCustomMenuItem {
  id: string;
  category: string;
  name: string;
  halfPrice: string | null;
  mediumPrice: string | null;
  fullPrice: string | null;
  notes: string | null;
  imageUrl: string | null;
  isVeg: boolean;
  createdAt: string;
  updatedAt: string;
}

function loadCustomMenuFromDisk(): ServerCustomMenuItem[] {
  try {
    if (fs.existsSync(CUSTOM_MENU_DB_FILE)) {
      const raw = fs.readFileSync(CUSTOM_MENU_DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch (err) {
    console.warn('[CustomMenu] Failed to read custom menu DB:', err);
  }
  return [];
}

function saveCustomMenuToDisk(list: ServerCustomMenuItem[]): void {
  try {
    fs.writeFileSync(CUSTOM_MENU_DB_FILE, JSON.stringify(list, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[CustomMenu] Failed to write custom menu DB:', err);
  }
}

let customMenuItemsList: ServerCustomMenuItem[] = loadCustomMenuFromDisk();

app.get('/api/custom-menu-items', async (_req, res) => {
  try {
    if (isMongoConnected()) {
      try {
        const mongoItems = await fetchCustomMenuFromMongo();
        if (mongoItems.length > 0 || customMenuItemsList.length === 0) {
          customMenuItemsList = mongoItems;
        }
      } catch (mongoErr: any) {
        console.warn('[MongoDB] Custom menu read failed, serving cached list:', mongoErr?.message || mongoErr);
      }
    }
    res.json({ items: customMenuItemsList });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to load custom menu items' });
  }
});

app.post('/api/custom-menu-items', async (req, res) => {
  try {
    const incomingList = Array.isArray(req.body?.items)
      ? req.body.items
      : req.body?.item
      ? [req.body.item]
      : [];

    if (incomingList.length === 0) {
      return res.status(400).json({ error: 'No menu items provided.' });
    }

    const now = new Date().toISOString();
    const upsertedItems: ServerCustomMenuItem[] = [];
    for (const rawItem of incomingList) {
      const id = String(rawItem?.id || `custom-${Date.now()}`)
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 64);
      const category = String(rawItem?.category || '').trim().slice(0, 80);
      const name = String(rawItem?.name || '').trim().slice(0, 120);
      if (!id || !category || !name) continue;

      const idx = customMenuItemsList.findIndex((m) => m.id === id);
      const prev = idx !== -1 ? customMenuItemsList[idx] : undefined;
      const normalized: ServerCustomMenuItem = {
        id,
        category,
        name,
        halfPrice: rawItem?.halfPrice ? String(rawItem.halfPrice).trim().slice(0, 16) : null,
        mediumPrice: rawItem?.mediumPrice ? String(rawItem.mediumPrice).trim().slice(0, 16) : null,
        fullPrice: rawItem?.fullPrice ? String(rawItem.fullPrice).trim().slice(0, 16) : null,
        notes: rawItem?.notes ? String(rawItem.notes).trim().slice(0, 300) : null,
        imageUrl: rawItem?.imageUrl ? String(rawItem.imageUrl).trim().slice(0, 250000) : null,
        isVeg: true,
        createdAt: prev?.createdAt || now,
        updatedAt: now,
      };

      if (idx === -1) {
        customMenuItemsList.unshift(normalized);
      } else {
        customMenuItemsList[idx] = normalized;
      }
      upsertedItems.push(normalized);
    }

    saveCustomMenuToDisk(customMenuItemsList);
    if (isMongoConnected() && upsertedItems.length > 0) {
      await upsertCustomMenuItemsInMongo(upsertedItems);
    }
    res.json({ success: true, items: customMenuItemsList });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to save custom menu items' });
  }
});

app.delete('/api/custom-menu-items/:itemId', async (req, res) => {
  try {
    const itemId = typeof req.params.itemId === 'string' ? req.params.itemId.trim() : '';
    if (!itemId || itemId.length > 64) {
      return res.status(400).json({ error: 'Invalid menu item ID.' });
    }
    const before = customMenuItemsList.length;
    customMenuItemsList = customMenuItemsList.filter((m) => m.id !== itemId);
    if (customMenuItemsList.length < before) {
      saveCustomMenuToDisk(customMenuItemsList);
    }
    if (isMongoConnected()) {
      await deleteCustomMenuItemFromMongo(itemId);
    }
    res.json({ success: true, items: customMenuItemsList });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to delete custom menu item' });
  }
});

// 0i. User Profiles & Auth (MongoDB-backed, persists across Chrome data clears)
const USER_PROFILES_DB_FILE = path.join(process.cwd(), '.user-profiles-db.json');
const SESSION_COOKIE_NAME = 'f4e_session';
const SESSION_SIGNING_SECRET =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const AUTH_FIXED_PIN_CODE = '246725';
const AUTH_GMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@gmail\.com$/;

function loadUserProfilesFromDisk(): MongoUserProfileDoc[] {
  try {
    if (fs.existsSync(USER_PROFILES_DB_FILE)) {
      const raw = fs.readFileSync(USER_PROFILES_DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    }
  } catch (err) {
    console.warn('[UserProfiles] Failed to read profiles DB:', err);
  }
  return [];
}

function saveUserProfilesToDisk(list: MongoUserProfileDoc[]): void {
  try {
    fs.writeFileSync(USER_PROFILES_DB_FILE, JSON.stringify(list, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[UserProfiles] Failed to write profiles DB:', err);
  }
}

let userProfilesList: MongoUserProfileDoc[] = loadUserProfilesFromDisk();

async function waitForMongoReady(): Promise<void> {
  if (isMongoConnected() || !mongoInitPromise) return;
  await Promise.race([
    mongoInitPromise,
    new Promise<void>((resolve) => setTimeout(resolve, 4500)),
  ]);
}

function hashUserPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyUserPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

function parseIndianContactServer(input: string): {
  valid: boolean;
  formatted: string;
  error?: string;
} {
  const trimmed = String(input || '').trim();
  if (!trimmed) {
    return { valid: false, formatted: '', error: 'Please enter a 10-digit Indian mobile number (+91).' };
  }
  if ((trimmed.startsWith('+') && !trimmed.startsWith('+91')) || (trimmed.startsWith('00') && !trimmed.startsWith('0091'))) {
    return { valid: false, formatted: '', error: 'Only India country code (+91) is valid.' };
  }
  const digits = extractIndianTenDigitsServer(trimmed);
  if (digits.length !== 10) {
    return { valid: false, formatted: '', error: 'Please enter an exact 10-digit mobile number (+91 India code).' };
  }
  return { valid: true, formatted: `+91 ${digits}` };
}

function createUserSessionToken(user: PublicUserProfileDoc): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
    }),
    'utf-8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyUserSessionToken(token: string): { sub: string; email: string } | null {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payloadB64, sigB64] = token.split('.');
  if (!payloadB64 || !sigB64) return null;
  try {
    const expectedSig = crypto
      .createHmac('sha256', SESSION_SIGNING_SECRET)
      .update(payloadB64)
      .digest('base64url');
    const sigBuf = Buffer.from(sigB64);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8'));
    if (!decoded?.sub || !decoded?.email || Number(decoded.exp) < Date.now()) {
      return null;
    }
    return { sub: String(decoded.sub), email: String(decoded.email).toLowerCase() };
  } catch {
    return null;
  }
}

function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return out;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const k = part.slice(0, eqIdx).trim();
    const v = part.slice(eqIdx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function setUserSessionCookie(res: express.Response, req: express.Request, token: string): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${30 * 24 * 60 * 60}`,
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearUserSessionCookie(res: express.Response, req: express.Request): void {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttps) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function extractAuthenticatedUser(req: express.Request): { sub: string; email: string } | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const verified = verifyUserSessionToken(token);
    if (verified) return verified;
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    const originHeader = req.headers.origin;
    const expectedHost = (req.headers['x-forwarded-host'] || req.headers.host || '').toString();
    const hasCustomHeader = req.headers['x-requested-with'] === 'XMLHttpRequest';
    let originMatches = false;
    if (typeof originHeader === 'string' && expectedHost) {
      try {
        originMatches = new URL(originHeader).host === expectedHost;
      } catch {
        originMatches = false;
      }
    }
    if (req.method === 'GET' || originMatches || hasCustomHeader) {
      return verifyUserSessionToken(cookieToken);
    }
  }
  return null;
}

// 3-Digit Email OTP Store (in-memory, 10m expiry)
const emailOtpStore = new Map<string, { code: string; expiresAt: number }>();
const verifiedEmailOtpStore = new Map<string, number>();

async function sendOtpEmailIfConfigured(
  toEmail: string,
  otpCode: string,
  fullName?: string
): Promise<boolean> {
  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail = process.env.RESEND_FROM_EMAIL?.trim() || 'Friends 4 Ever Cafe <onboarding@resend.dev>';
  const subject = `${otpCode} is your Friends 4 Ever Cafe verification code`;
  const html = `<div style="font-family:sans-serif;padding:16px"><h2>Friends 4 Ever Coffee Cafe</h2><p>Hi ${String(fullName || 'Guest').replace(/[<>&"]/g, '')},</p><p>Your 3-digit email verification OTP is:</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px">${otpCode}</p><p>Valid for 10 minutes.</p></div>`;

  if (resendApiKey) {
    try {
      const resp = await fetchTextWithIpv4Fallback('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from: fromEmail, to: [toEmail], subject, html }),
        timeoutMs: 10000,
      });
      if (resp.ok) return true;
    } catch (err) {
      console.warn('[OTP Resend] Failed:', err);
    }
  }

  const gmailUser = process.env.GMAIL_USER?.trim();
  const gmailPass = process.env.GMAIL_APP_PASSWORD?.trim();
  const smtpHost = process.env.SMTP_HOST?.trim();
  const smtpPort = Number(process.env.SMTP_PORT) || 587;
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();

  if ((gmailUser && gmailPass) || (smtpHost && smtpUser && smtpPass)) {
    try {
      const transporter = gmailUser && gmailPass
        ? nodemailer.createTransport({ service: 'gmail', auth: { user: gmailUser, pass: gmailPass } })
        : nodemailer.createTransport({
            host: smtpHost,
            port: smtpPort,
            secure: smtpPort === 465,
            auth: { user: smtpUser, pass: smtpPass },
          });
      await transporter.sendMail({
        from: gmailUser || smtpUser,
        to: toEmail,
        subject,
        html,
      });
      return true;
    } catch (err) {
      console.warn('[OTP SMTP] Failed:', err);
    }
  }

  return false;
}

app.post('/api/auth/send-otp', async (req, res) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim().slice(0, 80) : '';
    if (!email || !AUTH_GMAIL_REGEX.test(email)) {
      return res.status(400).json({ success: false, error: 'Email address must end with @gmail.com.' });
    }
    const otpCode = String(crypto.randomInt(100, 1000));
    emailOtpStore.set(email, { code: otpCode, expiresAt: Date.now() + 10 * 60 * 1000 });
    const sentViaEmail = await sendOtpEmailIfConfigured(email, otpCode, fullName);
    res.json({
      success: true,
      deliveryMode: sentViaEmail ? 'email' : 'preview',
      ...(sentViaEmail ? {} : { previewOtp: otpCode }),
      message: sentViaEmail ? 'OTP sent to Gmail.' : 'Preview OTP generated.',
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to generate OTP.' });
  }
});

app.post('/api/auth/verify-otp', (req, res) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
    if (!email || !AUTH_GMAIL_REGEX.test(email)) {
      return res.status(400).json({ success: false, error: 'Please enter a valid @gmail.com address.' });
    }
    if (!/^\d{3}$/.test(otp)) {
      return res.status(400).json({ success: false, error: 'Please enter a valid 3-digit OTP.' });
    }
    const record = emailOtpStore.get(email);
    if (!record || Date.now() > record.expiresAt) {
      return res.status(400).json({ success: false, error: 'OTP expired or not requested. Please resend OTP.' });
    }
    if (record.code !== otp) {
      return res.status(400).json({ success: false, error: 'Incorrect 3-digit OTP. Please try again.' });
    }
    emailOtpStore.delete(email);
    verifiedEmailOtpStore.set(email, Date.now() + 30 * 60 * 1000);
    res.json({ success: true, verified: true, message: 'Email verified successfully.' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'OTP verification failed.' });
  }
});

app.post('/api/auth/register', async (req, res) => {
  try {
    await waitForMongoReady();
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim().slice(0, 100) : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const contactInput = typeof req.body?.contactNumber === 'string' ? req.body.contactNumber.trim() : '';
    const address = typeof req.body?.address === 'string' ? req.body.address.trim().slice(0, 400) : '';
    const pinCode =
      typeof req.body?.pinCode === 'string' && req.body.pinCode.trim()
        ? req.body.pinCode.trim()
        : AUTH_FIXED_PIN_CODE;
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

    if (!fullName) {
      return res.status(400).json({ success: false, error: 'Please enter your Full Name.' });
    }
    if (!email || !AUTH_GMAIL_REGEX.test(email)) {
      return res.status(400).json({
        success: false,
        error: 'Email address must end with @gmail.com (e.g. yourname@gmail.com).',
      });
    }
    const phoneCheck = parseIndianContactServer(contactInput);
    if (!phoneCheck.valid) {
      return res.status(400).json({ success: false, error: phoneCheck.error });
    }
    if (!address) {
      return res.status(400).json({ success: false, error: 'Please enter your Delivery Address.' });
    }
    if (pinCode !== AUTH_FIXED_PIN_CODE) {
      return res.status(400).json({ success: false, error: `Pin Code is fixed to ${AUTH_FIXED_PIN_CODE} only.` });
    }
    if (!/^\d{5}$/.test(password)) {
      return res.status(400).json({ success: false, error: 'Password must be exactly 5 digits (e.g. 12345).' });
    }

    const existingMongo = isMongoConnected() ? await findUserProfileByEmailFromMongo(email) : null;
    const existingDisk = userProfilesList.find((u) => u.email.toLowerCase() === email);
    if (existingMongo || existingDisk) {
      return res.status(409).json({
        success: false,
        error: 'This email is already registered. Please log in instead.',
      });
    }

    const verifiedUntil = verifiedEmailOtpStore.get(email) || 0;
    const emailVerified = verifiedUntil > Date.now();
    if (emailVerified) {
      verifiedEmailOtpStore.delete(email);
    }

    const now = new Date().toISOString();
    const newUserDoc: MongoUserProfileDoc = {
      id: `user_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      fullName,
      email,
      contactNumber: phoneCheck.formatted,
      address,
      pinCode: AUTH_FIXED_PIN_CODE,
      passwordHash: hashUserPassword(password),
      emailVerified,
      createdAt: now,
      updatedAt: now,
    };

    userProfilesList.unshift(newUserDoc);
    saveUserProfilesToDisk(userProfilesList);
    if (isMongoConnected()) {
      await upsertUserProfileInMongo(newUserDoc);
    }

    const publicUser = toPublicUserProfile(newUserDoc);
    const token = createUserSessionToken(publicUser);
    setUserSessionCookie(res, req, token);
    res.status(201).json({ success: true, user: publicUser, token });
  } catch (err: any) {
    console.error('[Auth Register] Error:', err);
    res.status(500).json({ success: false, error: err?.message || 'Registration failed.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    await waitForMongoReady();
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

    if (!email || !AUTH_GMAIL_REGEX.test(email)) {
      return res.status(400).json({
        success: false,
        error: 'Please enter a valid Email ending with @gmail.com.',
      });
    }
    if (!/^\d{5}$/.test(password)) {
      return res.status(400).json({ success: false, error: 'Password must be exactly 5 digits.' });
    }

    let userDoc: MongoUserProfileDoc | null = null;
    if (isMongoConnected()) {
      userDoc = await findUserProfileByEmailFromMongo(email);
    }
    if (!userDoc) {
      userDoc = userProfilesList.find((u) => u.email.toLowerCase() === email) || null;
      if (userDoc && isMongoConnected()) {
        await upsertUserProfileInMongo(userDoc).catch(() => {});
      }
    }

    if (!userDoc) {
      return res.status(401).json({
        success: false,
        error: 'No account found with this email. Please sign up first.',
      });
    }

    if (!verifyUserPassword(password, userDoc.passwordHash)) {
      return res.status(401).json({
        success: false,
        error: 'Incorrect 5-digit password. Please try again.',
      });
    }

    const publicUser = toPublicUserProfile(userDoc);
    const token = createUserSessionToken(publicUser);
    setUserSessionCookie(res, req, token);
    res.json({ success: true, user: publicUser, token });
  } catch (err: any) {
    console.error('[Auth Login] Error:', err);
    res.status(500).json({ success: false, error: err?.message || 'Login failed.' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  clearUserSessionCookie(res, req);
  res.json({ success: true });
});

app.get('/api/auth/me', async (req, res) => {
  try {
    await waitForMongoReady();
    const session = extractAuthenticatedUser(req);
    if (!session) {
      return res.status(401).json({ success: false, error: 'Not authenticated.' });
    }
    let userDoc: MongoUserProfileDoc | null = null;
    if (isMongoConnected()) {
      userDoc = await findUserProfileByIdFromMongo(session.sub);
    }
    if (!userDoc) {
      userDoc = userProfilesList.find((u) => u.id === session.sub) || null;
    }
    if (!userDoc) {
      return res.status(404).json({ success: false, error: 'Account not found.' });
    }
    const publicUser = toPublicUserProfile(userDoc);
    const token = createUserSessionToken(publicUser);
    res.json({ success: true, user: publicUser, token });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to load profile.' });
  }
});

app.put('/api/auth/profile', async (req, res) => {
  try {
    await waitForMongoReady();
    const session = extractAuthenticatedUser(req);
    if (!session) {
      return res.status(401).json({
        success: false,
        error: 'Session expired. Please log in again to update your profile.',
      });
    }

    let currentDoc: MongoUserProfileDoc | null = null;
    if (isMongoConnected()) {
      currentDoc = await findUserProfileByIdFromMongo(session.sub);
    }
    if (!currentDoc) {
      currentDoc = userProfilesList.find((u) => u.id === session.sub) || null;
    }
    if (!currentDoc) {
      return res.status(404).json({ success: false, error: 'User profile not found.' });
    }

    const nextFullName =
      typeof req.body?.fullName === 'string' && req.body.fullName.trim()
        ? req.body.fullName.trim().slice(0, 100)
        : currentDoc.fullName;
    const nextEmail =
      typeof req.body?.email === 'string' && req.body.email.trim()
        ? req.body.email.trim().toLowerCase()
        : currentDoc.email;

    if (!AUTH_GMAIL_REGEX.test(nextEmail)) {
      return res.status(400).json({
        success: false,
        error: 'Email address must end with @gmail.com (e.g. yourname@gmail.com).',
      });
    }

    if (nextEmail !== currentDoc.email) {
      const conflictMongo = isMongoConnected() ? await findUserProfileByEmailFromMongo(nextEmail) : null;
      const conflictDisk = userProfilesList.find(
        (u) => u.email.toLowerCase() === nextEmail && u.id !== currentDoc!.id
      );
      if ((conflictMongo && conflictMongo.id !== currentDoc.id) || conflictDisk) {
        return res.status(409).json({
          success: false,
          error: 'Another account already uses this email address.',
        });
      }
    }

    let nextContact = currentDoc.contactNumber;
    if (typeof req.body?.contactNumber === 'string' && req.body.contactNumber.trim()) {
      const phoneCheck = parseIndianContactServer(req.body.contactNumber);
      if (!phoneCheck.valid) {
        return res.status(400).json({ success: false, error: phoneCheck.error });
      }
      nextContact = phoneCheck.formatted;
    }

    const nextAddress =
      typeof req.body?.address === 'string' && req.body.address.trim()
        ? req.body.address.trim().slice(0, 400)
        : currentDoc.address;

    const requestedPin = typeof req.body?.pinCode === 'string' ? req.body.pinCode.trim() : AUTH_FIXED_PIN_CODE;
    if (requestedPin !== AUTH_FIXED_PIN_CODE) {
      return res.status(400).json({ success: false, error: `Pin Code is fixed to ${AUTH_FIXED_PIN_CODE} only.` });
    }

    let nextPasswordHash = currentDoc.passwordHash;
    const nextPasswordRaw = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (nextPasswordRaw) {
      if (!/^\d{5}$/.test(nextPasswordRaw)) {
        return res.status(400).json({ success: false, error: 'New password must be exactly 5 digits.' });
      }
      nextPasswordHash = hashUserPassword(nextPasswordRaw);
    }

    const updatedDoc: MongoUserProfileDoc = {
      ...currentDoc,
      fullName: nextFullName,
      email: nextEmail,
      contactNumber: nextContact,
      address: nextAddress,
      pinCode: AUTH_FIXED_PIN_CODE,
      passwordHash: nextPasswordHash,
      updatedAt: new Date().toISOString(),
    };

    const idx = userProfilesList.findIndex((u) => u.id === updatedDoc.id);
    if (idx === -1) {
      userProfilesList.unshift(updatedDoc);
    } else {
      userProfilesList[idx] = updatedDoc;
    }
    saveUserProfilesToDisk(userProfilesList);
    if (isMongoConnected()) {
      await upsertUserProfileInMongo(updatedDoc);
    }

    const publicUser = toPublicUserProfile(updatedDoc);
    const token = createUserSessionToken(publicUser);
    setUserSessionCookie(res, req, token);
    res.json({ success: true, user: publicUser, token });
  } catch (err: any) {
    console.error('[Auth Profile Update] Error:', err);
    res.status(500).json({ success: false, error: err?.message || 'Failed to update profile.' });
  }
});

// Admin Panel: List & Delete Registered User Profiles from MongoDB
app.get('/api/admin/user-profiles', async (_req, res) => {
  try {
    await waitForMongoReady();
    if (isMongoConnected()) {
      const profiles = await fetchUserProfilesFromMongo();
      return res.json({ profiles });
    }
    const diskPublic = userProfilesList.map(toPublicUserProfile);
    res.json({ profiles: diskPublic });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load user profiles.' });
  }
});

app.delete('/api/admin/user-profiles/:userId', async (req, res) => {
  try {
    await waitForMongoReady();
    const userId = typeof req.params.userId === 'string' ? req.params.userId.trim() : '';
    if (!userId || !/^[a-zA-Z0-9_-]{4,80}$/.test(userId)) {
      return res.status(400).json({ error: 'Invalid user profile ID.' });
    }
    const before = userProfilesList.length;
    userProfilesList = userProfilesList.filter((u) => u.id !== userId);
    let deleted = userProfilesList.length < before;
    if (deleted) {
      saveUserProfilesToDisk(userProfilesList);
    }
    if (isMongoConnected()) {
      const mongoDeleted = await deleteUserProfileFromMongo(userId);
      deleted = deleted || mongoDeleted;
    }
    res.json({ success: true, deleted });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to delete user profile.' });
  }
});

// 0j. Admin Panel & Storefront: Custom Hero Banner (Image or Video + Text Overlay)
const CUSTOM_BANNER_DB_FILE = path.join(process.cwd(), '.custom-banner.json');
const BANNER_MEDIA_DIR = path.join(process.cwd(), '.banner-media');

const DEFAULT_CUSTOM_BANNER: MongoCustomBannerDoc = {
  key: 'hero_banner',
  mediaType: 'default',
  mediaUrl: '',
  mediaFilename: '',
  showTextOverlay: true,
  kickerText: 'Chandpur · 100% Pure Veg · Dine-in & Takeaway',
  titleText: 'Friends 4 Ever Coffee Cafe',
  subtitleText:
    'Handcrafted coffee, stone-baked pizzas, crispy burgers, thick shakes & fresh cafe bites made to order.',
  hoursLabel: 'Open Daily',
  hoursValue: '10 AM – 10 PM',
  updatedAt: new Date(0).toISOString(),
};

const ALLOWED_BANNER_MIME_EXT: Record<string, { ext: string; kind: 'image' | 'video' }> = {
  'image/jpeg': { ext: 'jpg', kind: 'image' },
  'image/jpg': { ext: 'jpg', kind: 'image' },
  'image/png': { ext: 'png', kind: 'image' },
  'image/webp': { ext: 'webp', kind: 'image' },
  'image/gif': { ext: 'gif', kind: 'image' },
  'video/mp4': { ext: 'mp4', kind: 'video' },
  'video/webm': { ext: 'webm', kind: 'video' },
  'video/quicktime': { ext: 'mov', kind: 'video' },
  'video/ogg': { ext: 'ogv', kind: 'video' },
};

const EXT_TO_BANNER_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  ogv: 'video/ogg',
};

function ensureBannerMediaDir(): void {
  if (!fs.existsSync(BANNER_MEDIA_DIR)) {
    fs.mkdirSync(BANNER_MEDIA_DIR, { recursive: true });
  }
}

function loadCustomBannerFromDisk(): MongoCustomBannerDoc {
  try {
    if (fs.existsSync(CUSTOM_BANNER_DB_FILE)) {
      const raw = fs.readFileSync(CUSTOM_BANNER_DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return {
          ...DEFAULT_CUSTOM_BANNER,
          ...parsed,
          key: 'hero_banner',
        };
      }
    }
  } catch (err) {
    console.warn('[CustomBanner] Failed to read banner config:', err);
  }
  return { ...DEFAULT_CUSTOM_BANNER };
}

function saveCustomBannerToDisk(banner: MongoCustomBannerDoc): void {
  try {
    fs.writeFileSync(CUSTOM_BANNER_DB_FILE, JSON.stringify(banner, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[CustomBanner] Failed to write banner config:', err);
  }
}

function isSafeBannerMediaUrl(url: string): boolean {
  const trimmed = String(url || '').trim();
  if (!trimmed) return true;
  if (/^\/api\/banner-media\/banner_[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp|gif|mp4|webm|mov|ogv)$/.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

async function cleanupUnusedBannerMediaFile(filename?: string): Promise<void> {
  const clean = typeof filename === 'string' ? filename.trim() : '';
  if (!clean || !/^banner_[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp|gif|mp4|webm|mov|ogv)$/.test(clean)) {
    return;
  }
  try {
    const targetPath = path.resolve(BANNER_MEDIA_DIR, clean);
    if (targetPath.startsWith(path.resolve(BANNER_MEDIA_DIR) + path.sep) && fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
  } catch {
    // ignore disk cleanup errors
  }
  if (isMongoConnected()) {
    await deleteBannerMediaFromMongo(clean).catch(() => {});
  }
}

let customBannerConfig: MongoCustomBannerDoc = loadCustomBannerFromDisk();

app.get('/api/custom-banner', async (_req, res) => {
  try {
    await waitForMongoReady();
    if (isMongoConnected()) {
      const mongoBanner = await fetchCustomBannerFromMongo();
      if (mongoBanner) {
        customBannerConfig = { ...DEFAULT_CUSTOM_BANNER, ...mongoBanner, key: 'hero_banner' };
        saveCustomBannerToDisk(customBannerConfig);
      }
    }
    res.json({ banner: customBannerConfig });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to load custom banner.' });
  }
});

app.post(
  '/api/custom-banner/upload',
  express.raw({
    type: ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime', 'video/ogg', 'application/octet-stream'],
    limit: '45mb',
  }),
  async (req, res) => {
    try {
      await waitForMongoReady();
      const rawContentType = String(req.headers['content-type'] || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const hintedMime = String(req.headers['x-file-mime'] || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const effectiveMime = ALLOWED_BANNER_MIME_EXT[rawContentType]
        ? rawContentType
        : ALLOWED_BANNER_MIME_EXT[hintedMime]
        ? hintedMime
        : '';

      const meta = ALLOWED_BANNER_MIME_EXT[effectiveMime];
      if (!meta) {
        return res.status(400).json({
          success: false,
          error: 'Only JPG, PNG, WebP, GIF images or MP4, WebM, MOV videos are supported.',
        });
      }

      const fileBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (fileBuffer.length === 0) {
        return res.status(400).json({ success: false, error: 'Uploaded file is empty.' });
      }
      if (fileBuffer.length > 45 * 1024 * 1024) {
        return res.status(413).json({ success: false, error: 'File size must be 45 MB or smaller.' });
      }

      ensureBannerMediaDir();
      const safeFilename = `banner_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${meta.ext}`;
      const targetPath = path.resolve(BANNER_MEDIA_DIR, safeFilename);
      if (!targetPath.startsWith(path.resolve(BANNER_MEDIA_DIR) + path.sep)) {
        return res.status(400).json({ success: false, error: 'Invalid upload destination.' });
      }

      fs.writeFileSync(targetPath, fileBuffer);

      if (isMongoConnected() && fileBuffer.length <= 10 * 1024 * 1024) {
        await saveBannerMediaInMongo({
          filename: safeFilename,
          mimeType: effectiveMime,
          sizeBytes: fileBuffer.length,
          dataBase64: fileBuffer.toString('base64'),
          createdAt: new Date().toISOString(),
        }).catch((err) => {
          console.warn('[CustomBanner] Mongo media backup skipped:', err?.message || err);
        });
      }

      res.status(201).json({
        success: true,
        mediaType: meta.kind,
        mediaFilename: safeFilename,
        mediaUrl: `/api/banner-media/${safeFilename}`,
        sizeBytes: fileBuffer.length,
      });
    } catch (err: any) {
      console.error('[CustomBanner Upload] Error:', err);
      res.status(500).json({ success: false, error: err?.message || 'Banner media upload failed.' });
    }
  }
);

app.get('/api/banner-media/:filename', async (req, res) => {
  try {
    const filename = typeof req.params.filename === 'string' ? req.params.filename.trim() : '';
    if (!/^banner_[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp|gif|mp4|webm|mov|ogv)$/.test(filename)) {
      return res.status(400).json({ error: 'Invalid media filename.' });
    }

    ensureBannerMediaDir();
    const resolvedPath = path.resolve(BANNER_MEDIA_DIR, filename);
    if (!resolvedPath.startsWith(path.resolve(BANNER_MEDIA_DIR) + path.sep)) {
      return res.status(400).json({ error: 'Invalid media path.' });
    }

    if (!fs.existsSync(resolvedPath)) {
      await waitForMongoReady();
      if (isMongoConnected()) {
        const mongoMedia = await fetchBannerMediaFromMongo(filename);
        if (mongoMedia && mongoMedia.dataBase64) {
          fs.writeFileSync(resolvedPath, Buffer.from(mongoMedia.dataBase64, 'base64'));
        }
      }
    }

    if (!fs.existsSync(resolvedPath)) {
      return res.status(404).json({ error: 'Banner media not found.' });
    }

    const ext = filename.split('.').pop()?.toLowerCase() || '';
    const mime = EXT_TO_BANNER_MIME[ext] || 'application/octet-stream';
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(resolvedPath);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Failed to stream banner media.' });
  }
});

app.put('/api/custom-banner', async (req, res) => {
  try {
    await waitForMongoReady();
    const rawMediaType = req.body?.mediaType;
    const mediaType: 'default' | 'image' | 'video' =
      rawMediaType === 'image' || rawMediaType === 'video' ? rawMediaType : 'default';

    const mediaUrl =
      mediaType === 'default'
        ? ''
        : typeof req.body?.mediaUrl === 'string'
        ? req.body.mediaUrl.trim().slice(0, 2000)
        : '';

    if (mediaType !== 'default' && !mediaUrl) {
      return res.status(400).json({
        success: false,
        error: 'Please upload an image/video or enter a valid media URL.',
      });
    }

    if (!isSafeBannerMediaUrl(mediaUrl)) {
      return res.status(400).json({
        success: false,
        error: 'Media URL must be an uploaded banner file or an https:// / http:// link.',
      });
    }

    const mediaFilename =
      typeof req.body?.mediaFilename === 'string' &&
      /^banner_[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp|gif|mp4|webm|mov|ogv)$/.test(
        req.body.mediaFilename.trim()
      )
        ? req.body.mediaFilename.trim()
        : '';

    const prevFilename = customBannerConfig.mediaFilename;

    const updatedBanner: MongoCustomBannerDoc = {
      key: 'hero_banner',
      mediaType,
      mediaUrl,
      mediaFilename,
      showTextOverlay:
        typeof req.body?.showTextOverlay === 'boolean' ? req.body.showTextOverlay : true,
      kickerText:
        typeof req.body?.kickerText === 'string'
          ? req.body.kickerText.trim().slice(0, 120)
          : DEFAULT_CUSTOM_BANNER.kickerText,
      titleText:
        typeof req.body?.titleText === 'string'
          ? req.body.titleText.trim().slice(0, 120)
          : DEFAULT_CUSTOM_BANNER.titleText,
      subtitleText:
        typeof req.body?.subtitleText === 'string'
          ? req.body.subtitleText.trim().slice(0, 240)
          : DEFAULT_CUSTOM_BANNER.subtitleText,
      hoursLabel:
        typeof req.body?.hoursLabel === 'string'
          ? req.body.hoursLabel.trim().slice(0, 40)
          : DEFAULT_CUSTOM_BANNER.hoursLabel,
      hoursValue:
        typeof req.body?.hoursValue === 'string'
          ? req.body.hoursValue.trim().slice(0, 40)
          : DEFAULT_CUSTOM_BANNER.hoursValue,
      updatedAt: new Date().toISOString(),
    };

    customBannerConfig = updatedBanner;
    saveCustomBannerToDisk(customBannerConfig);
    if (isMongoConnected()) {
      await upsertCustomBannerInMongo(customBannerConfig);
    }

    if (prevFilename && prevFilename !== mediaFilename) {
      await cleanupUnusedBannerMediaFile(prevFilename);
    }

    res.json({ success: true, banner: customBannerConfig });
  } catch (err: any) {
    console.error('[CustomBanner Save] Error:', err);
    res.status(500).json({ success: false, error: err?.message || 'Failed to save custom banner.' });
  }
});

app.delete('/api/custom-banner', async (_req, res) => {
  try {
    await waitForMongoReady();
    const prevFilename = customBannerConfig.mediaFilename;
    customBannerConfig = { ...DEFAULT_CUSTOM_BANNER, updatedAt: new Date().toISOString() };
    saveCustomBannerToDisk(customBannerConfig);
    if (isMongoConnected()) {
      await deleteCustomBannerFromMongo();
    }
    if (prevFilename) {
      await cleanupUnusedBannerMediaFile(prevFilename);
    }
    res.json({ success: true, banner: customBannerConfig });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to reset custom banner.' });
  }
});

// 1. Get products (with filtering, searching, and admin controls)
app.get('/api/products', (req, res) => {
  try {
    const { category, search, admin } = req.query;
    
    let filtered = [...productsList];

    // If search query is provided
    if (search) {
      const term = String(search).toLowerCase();
      filtered = filtered.filter(p => 
        p.name.toLowerCase().includes(term) || 
        (p.description && p.description.toLowerCase().includes(term)) ||
        p.category.toLowerCase().includes(term)
      );
    }

    // If category is specified
    if (category && category !== 'All') {
      filtered = filtered.filter(p => p.category === category);
    }

    // Customers should only see active/available items
    if (admin !== 'true') {
      filtered = filtered.filter(p => p.isAvailable);
    }

    res.json(filtered);
  } catch (err: any) {
    console.error('Error fetching products:', err);
    res.status(500).json({ error: err.message || 'Connecting to store catalog failed.' });
  }
});

// 2. Add product (Admin only)
app.post('/api/products', (req, res) => {
  try {
    const { name, category, price, originalPrice, unit, stock, image, description, isAvailable } = req.body;

    if (!name || !category || price === undefined || !unit) {
      return res.status(400).json({ error: 'Name, Category, Price, and Unit are required.' });
    }

    const id = 'prod-' + Date.now();
    const newProduct = {
      id,
      name,
      category,
      price: Number(price),
      originalPrice: originalPrice ? Number(originalPrice) : Number(price),
      unit,
      stock: stock !== undefined ? Number(stock) : 50,
      image: image || 'placeholder',
      description: description || '',
      isAvailable: isAvailable !== undefined ? Boolean(isAvailable) : true
    };

    productsList.unshift(newProduct);
    res.status(201).json(newProduct);
  } catch (err: any) {
    console.error('Error adding product:', err);
    res.status(500).json({ error: err.message });
  }
});

// 3. Update product (Admin only)
app.put('/api/products/:id', (req, res) => {
  try {
    const { id } = req.params;
    const { name, category, price, originalPrice, unit, stock, image, description, isAvailable } = req.body;

    const productIndex = productsList.findIndex(p => p.id === id);
    if (productIndex === -1) {
      return res.status(404).json({ error: 'Product not found.' });
    }

    const existing = productsList[productIndex];
    const updatedProduct = {
      ...existing,
      name: name !== undefined ? name : existing.name,
      category: category !== undefined ? category : existing.category,
      price: price !== undefined ? Number(price) : existing.price,
      originalPrice: originalPrice !== undefined ? Number(originalPrice) : existing.originalPrice,
      unit: unit !== undefined ? unit : existing.unit,
      stock: stock !== undefined ? Number(stock) : existing.stock,
      image: image !== undefined ? image : existing.image,
      description: description !== undefined ? description : existing.description,
      isAvailable: isAvailable !== undefined ? Boolean(isAvailable) : existing.isAvailable
    };

    productsList[productIndex] = updatedProduct;
    res.json(updatedProduct);
  } catch (err: any) {
    console.error('Error updating product:', err);
    res.status(500).json({ error: err.message });
  }
});

// 4. Delete product (Admin only)
app.delete('/api/products/:id', (req, res) => {
  try {
    const { id } = req.params;
    const initialLength = productsList.length;
    productsList = productsList.filter(p => p.id !== id);

    if (productsList.length === initialLength) {
      return res.status(404).json({ error: 'Product not found.' });
    }

    res.json({ success: true, message: 'Product deleted from local listing successfully.' });
  } catch (err: any) {
    console.error('Error deleting product:', err);
    res.status(500).json({ error: err.message });
  }
});

// 5. Get all orders (Admin console view log)
app.get('/api/orders', (req, res) => {
  try {
    res.json(ordersList);
  } catch (err: any) {
    console.error('Error fetching orders:', err);
    res.status(500).json({ error: err.message });
  }
});

// 6. Submit a new order & deduct stock
app.post('/api/orders', (req, res) => {
  try {
    const { customerName, customerPhone, customerAddress, deliveryType, items } = req.body;

    if (!customerName || !customerPhone || !customerAddress || !items || items.length === 0) {
      return res.status(400).json({ error: 'Missing mandatory shipping information.' });
    }

    // Double check stock and construct order item details
    const finalizedItems: any[] = [];
    let totalAmount = 0;
    let savings = 0;

    for (const item of items) {
      const dbProduct = productsList.find(p => p.id === item.product.id);
      if (!dbProduct) {
        return res.status(400).json({ error: `Product ${item.product.name} is no longer in the store catalog.` });
      }

      if (dbProduct.stock < item.quantity) {
        return res.status(400).json({ error: `Not enough stock for ${dbProduct.name}. Only ${dbProduct.stock} units available.` });
      }

      // Deduct stock in-memory
      dbProduct.stock = Math.max(0, dbProduct.stock - item.quantity);

      const itemCost = dbProduct.price * item.quantity;
      const itemOriginalCost = (dbProduct.originalPrice || dbProduct.price) * item.quantity;
      totalAmount += itemCost;
      savings += (itemOriginalCost - itemCost);

      finalizedItems.push({
        id: dbProduct.id,
        name: dbProduct.name,
        unit: dbProduct.unit,
        price: dbProduct.price,
        quantity: item.quantity,
        image: dbProduct.image
      });
    }

    const orderId = 'order-' + Date.now();
    const newOrder = {
      id: orderId,
      customerName,
      customerPhone,
      customerAddress,
      deliveryType,
      items: finalizedItems,
      totalAmount,
      savings,
      status: 'Pending',
      createdAt: new Date().toISOString()
    };

    ordersList.unshift(newOrder);

    // Sync stock deduction & amount addition to Google Sheet / Excel in background
    try {
      fetch(GOOGLE_APPS_SCRIPT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bill_no: orderId,
          order_id: orderId,
          customer_name: customerName,
          customer_phone: customerPhone,
          table_or_address: customerAddress,
          order_type: deliveryType,
          grandtotal: totalAmount,
          items: finalizedItems.map(f => ({
            name: f.name,
            item_name: f.name,
            qty: f.quantity,
            stockdeduct: f.quantity,
            price: f.price,
            total: f.price * f.quantity
          }))
        })
      }).catch(err => console.error('[AppsScript Sync Background Error]:', err));
    } catch (e) {
      console.error('[AppsScript Trigger Error]:', e);
    }

    res.status(201).json(newOrder);
  } catch (err: any) {
    console.error('Error placing order:', err);
    res.status(500).json({ error: err.message });
  }
});

// 7. Get orders for specific customer by phone number
app.get('/api/orders/customer/:phone', (req, res) => {
  try {
    const { phone } = req.params;
    const customerOrders = ordersList.filter(o => o.customerPhone === phone);
    res.json(customerOrders);
  } catch (err: any) {
    console.error('Error retrieving customer orders:', err);
    res.status(500).json({ error: err.message });
  }
});

// 8. Register customer (Generate temporary OTP)
app.post('/api/customers/register', (req, res) => {
  try {
    const { email, fullName } = req.body;
    if (!email) {
      return res.status(400).json({ error: 'Email is required to verify account.' });
    }

    // Generate random 4 digit code
    const otp = Math.floor(1000 + Math.random() * 9000).toString();
    console.log(`[SIMULATED REGISTRATION OTP] Email: ${email}, OTP: ${otp}`);
    
    res.json({ success: true, otp });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 9. Verify OTP & Create account
app.post('/api/customers/verify', (req, res) => {
  try {
    const { fullName, email, password, phone, shippingAddress, city, pincode, code } = req.body;

    if (!email || !fullName || !phone || !pincode) {
      return res.status(400).json({ error: 'Missing account registration details.' });
    }

    // Check if user already exists
    const existing = customersList.find(c => c.email.toLowerCase() === email.toLowerCase());
    if (existing) {
      return res.status(400).json({ error: 'An account with this email already exists.' });
    }

    const newCustomer = {
      id: 'cust-' + Date.now(),
      fullName,
      email,
      password, // In memory plain text for simple validation
      phone,
      shippingAddress,
      city,
      pincode,
      isVerified: true,
      createdAt: new Date().toISOString()
    };

    customersList.push(newCustomer);
    
    // Omit password from output
    const { password: _, ...responseCustomer } = newCustomer;
    res.status(201).json({ success: true, customer: responseCustomer });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 10. Login Customer
app.post('/api/customers/login', (req, res) => {
  try {
    const { email, password } = req.body;

    const customer = customersList.find(c => c.email.toLowerCase() === email.toLowerCase() && c.password === password);
    if (!customer) {
      return res.status(401).json({ error: 'Invalid email address or password. Please try again.' });
    }

    // Omit password from response
    const { password: _, ...customerResponse } = customer;
    res.json({ success: true, customer: customerResponse });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 11. Update customer profile
app.put('/api/customers/update', (req, res) => {
  try {
    const { email, fullName, phone, shippingAddress, city, pincode } = req.body;

    const customerIndex = customersList.findIndex(c => c.email.toLowerCase() === email.toLowerCase());
    if (customerIndex === -1) {
      return res.status(404).json({ error: 'Customer account not found.' });
    }

    const currentData = customersList[customerIndex];
    const updatedCustomer = {
      ...currentData,
      fullName: fullName ? fullName.trim() : currentData.fullName,
      phone: phone ? phone.trim() : currentData.phone,
      shippingAddress: shippingAddress ? shippingAddress.trim() : currentData.shippingAddress,
      city: city ? city.trim() : currentData.city,
      pincode: pincode ? pincode.trim() : currentData.pincode,
    };

    customersList[customerIndex] = updatedCustomer;

    // Omit password from response
    const { password: _, ...customerResponse } = updatedCustomer;
    res.json({ success: true, customer: customerResponse });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 12. Update order status (Admin only)
app.put('/api/orders/:id/status', (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const orderIndex = ordersList.findIndex(o => o.id === id);
    if (orderIndex === -1) {
      return res.status(404).json({ error: 'Order not found.' });
    }

    ordersList[orderIndex].status = status;
    res.json(ordersList[orderIndex]);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 13. Reset catalog to defaults (Admin recovery tool)
app.post('/api/reset', (req, res) => {
  try {
    productsList = [...ALL_PRODUCTS];
    ordersList = [];
    customersList = [];
    res.json({ message: 'Catalog and orders reset to factory defaults successfully!', products: ALL_PRODUCTS });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 14. Analyze image from search camera (using server-side Gemini 3.5 Flash)
app.post('/api/analyze-image', async (req, res) => {
  try {
    const { image } = req.body;
    if (!image) {
      return res.status(400).json({ error: 'No image data provided.' });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: 'GEMINI_API_KEY is not configured in environment.' });
    }

    const ai = new GoogleGenAI({
      apiKey: apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });

    let base64Data = image;
    let mimeType = 'image/jpeg';
    const matches = image.match(/^data:([a-zA-Z0-9]+\/[a-zA-Z0-9-.+]+);base64,(.+)$/);
    if (matches && matches.length === 3) {
      mimeType = matches[1];
      base64Data = matches[2];
    }

    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: [
        {
          inlineData: {
            mimeType: mimeType,
            data: base64Data,
          },
        },
        {
          text: "Identify the grocery item, product, brand, or household object in this image. Respond with ONLY the single most relevant search keyword or category name (e.g., 'Apple', 'Tomato', 'Milk', 'Biscuit', 'Earphone', 'Charger', 'Bulb', 'Potato', 'Onion') in English. Keep it to 1 or 2 words max, with NO extra words, punctuation, or explanations.",
        },
      ],
    });

    const detectedText = response.text ? response.text.trim() : '';
    res.json({ keyword: detectedText });
  } catch (err: any) {
    console.error('Error in /api/analyze-image:', err);
    res.status(500).json({ error: err.message || 'Image analysis failed.' });
  }
});

/* -------------------------------------------
   Static Asset & Frontend Bundling Config
   ------------------------------------------- */

process.on('unhandledRejection', (reason) => {
  console.warn('[Server] Unhandled promise rejection:', reason instanceof Error ? reason.message : reason);
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`Server running on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  });

  server.on('error', (err) => {
    console.error('[Server] HTTP server error:', err);
  });

  // Connect MongoDB non-blockingly so pre-warming & health checks respond immediately on port 3000
  mongoInitPromise = initMongoConnection(cafeOrdersList, customMenuItemsList, userProfilesList)
    .then((mongoResult) => {
      if (mongoResult.connected) {
        const mergedOrderMap = new Map<string, ServerCafeOrder>();
        for (const o of mongoResult.orders) mergedOrderMap.set(o.orderId, o);
        for (const o of cafeOrdersList) {
          if (!mergedOrderMap.has(o.orderId)) mergedOrderMap.set(o.orderId, o);
        }
        cafeOrdersList = Array.from(mergedOrderMap.values()).sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );

        const mergedMenuMap = new Map<string, ServerCustomMenuItem>();
        for (const m of mongoResult.customMenuItems) mergedMenuMap.set(m.id, m);
        for (const m of customMenuItemsList) {
          if (!mergedMenuMap.has(m.id)) mergedMenuMap.set(m.id, m);
        }
        customMenuItemsList = Array.from(mergedMenuMap.values()).sort(
          (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        );

        const mergedProfileMap = new Map<string, MongoUserProfileDoc>();
        for (const u of mongoResult.userProfiles) mergedProfileMap.set(u.id, u);
        for (const u of userProfilesList) {
          if (!mergedProfileMap.has(u.id)) mergedProfileMap.set(u.id, u);
        }
        userProfilesList = Array.from(mergedProfileMap.values()).sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
      }
    })
    .catch((err) => {
      console.warn('[MongoDB] Background startup error:', err?.message || err);
    });
}

startServer().catch((err) => {
  console.error('[Server] Fatal startup failure:', err);
});
