import { Collection, Db, MongoClient } from 'mongodb';

export interface MongoCafeOrderDoc {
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

export interface MongoCustomMenuItemDoc {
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

export interface MongoUserProfileDoc {
  id: string;
  fullName: string;
  email: string;
  contactNumber: string;
  address: string;
  pinCode: string;
  passwordHash: string;
  emailVerified?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type PublicUserProfileDoc = Omit<MongoUserProfileDoc, 'passwordHash'>;

export interface MongoCustomBannerDoc {
  key: string;
  mediaType: 'default' | 'image' | 'video';
  mediaUrl: string;
  mediaFilename?: string;
  showTextOverlay: boolean;
  kickerText: string;
  titleText: string;
  subtitleText: string;
  hoursLabel: string;
  hoursValue: string;
  updatedAt: string;
}

export interface MongoBannerMediaDoc {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  dataBase64: string;
  createdAt: string;
}

let client: MongoClient | null = null;
let database: Db | null = null;
let ordersCollection: Collection<MongoCafeOrderDoc> | null = null;
let customMenuCollection: Collection<MongoCustomMenuItemDoc> | null = null;
let userProfilesCollection: Collection<MongoUserProfileDoc> | null = null;
let customBannerCollection: Collection<MongoCustomBannerDoc> | null = null;
let bannerMediaCollection: Collection<MongoBannerMediaDoc> | null = null;
let mongoConnected = false;
let lastMongoError: string | null = null;
let activeDbName = process.env.MONGODB_DB_NAME?.trim() || 'localmart';

function redactConnectionSecrets(msg: string): string {
  return String(msg || '')
    .replace(/mongodb(\+srv)?:\/\/[^\s@]+@/gi, 'mongodb$1://***:***@')
    .slice(0, 260);
}

function normalizeMongoUri(raw: string): string {
  let cleaned = (raw || '').trim();
  cleaned = cleaned.replace(/^["']+|["']+$/g, '').trim();
  if (/^MONGODB_URI\s*=/i.test(cleaned)) {
    cleaned = cleaned.replace(/^MONGODB_URI\s*=\s*/i, '').trim();
    cleaned = cleaned.replace(/^["']+|["']+$/g, '').trim();
  }
  const embeddedMatch = cleaned.match(/mongodb(?:\+srv)?:\/\/[^\s"'`<>]+/i);
  if (embeddedMatch && embeddedMatch[0]) {
    return embeddedMatch[0].trim();
  }
  return cleaned;
}

function resolveDatabaseName(uri: string): string {
  const envDb = process.env.MONGODB_DB_NAME?.trim();
  if (envDb) return envDb;
  try {
    const withoutQuery = uri.split('?')[0];
    const match = withoutQuery.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^/]+)$/i);
    if (match && match[1]) {
      return decodeURIComponent(match[1]);
    }
  } catch {
    // ignore URL parsing fallback
  }
  return 'localmart';
}

export function isMongoConfigured(): boolean {
  return normalizeMongoUri(process.env.MONGODB_URI || '').length > 0;
}

export function isMongoConnected(): boolean {
  return Boolean(
    mongoConnected &&
      database &&
      ordersCollection &&
      customMenuCollection &&
      userProfilesCollection &&
      customBannerCollection &&
      bannerMediaCollection
  );
}

export function getMongoHealthStatus(): {
  configured: boolean;
  validScheme: boolean;
  uriLength: number;
  connected: boolean;
  dbName: string;
  error: string | null;
} {
  const normalized = normalizeMongoUri(process.env.MONGODB_URI || '');
  return {
    configured: normalized.length > 0,
    validScheme: /^mongodb(?:\+srv)?:\/\//i.test(normalized),
    uriLength: normalized.length,
    connected: isMongoConnected(),
    dbName: activeDbName,
    error: isMongoConnected() ? null : lastMongoError,
  };
}

export async function initMongoConnection(
  seedOrders: MongoCafeOrderDoc[] = [],
  seedCustomMenuItems: MongoCustomMenuItemDoc[] = [],
  seedUserProfiles: MongoUserProfileDoc[] = []
): Promise<{
  connected: boolean;
  orders: MongoCafeOrderDoc[];
  customMenuItems: MongoCustomMenuItemDoc[];
  userProfiles: MongoUserProfileDoc[];
}> {
  const uri = normalizeMongoUri(process.env.MONGODB_URI || '');
  if (!uri) {
    lastMongoError = 'MONGODB_URI not configured';
    console.log('[MongoDB] MONGODB_URI not set in environment Secrets; using local JSON persistence.');
    return {
      connected: false,
      orders: seedOrders,
      customMenuItems: seedCustomMenuItems,
      userProfiles: seedUserProfiles,
    };
  }

  activeDbName = resolveDatabaseName(uri);

  try {
    if (!client) {
      client = new MongoClient(uri, {
        serverSelectionTimeoutMS: 8000,
        connectTimeoutMS: 8000,
        maxPoolSize: 10,
        family: 4,
      });
    }

    await client.connect();
    await client.db('admin').command({ ping: 1 });

    database = client.db(activeDbName);
    ordersCollection = database.collection<MongoCafeOrderDoc>('cafe_orders');
    customMenuCollection = database.collection<MongoCustomMenuItemDoc>('custom_menu_items');
    userProfilesCollection = database.collection<MongoUserProfileDoc>('user_profiles');
    customBannerCollection = database.collection<MongoCustomBannerDoc>('custom_banner');
    bannerMediaCollection = database.collection<MongoBannerMediaDoc>('banner_media');

    await Promise.all([
      ordersCollection.createIndex({ orderId: 1 }, { unique: true }),
      ordersCollection.createIndex({ createdAt: -1 }),
      ordersCollection.createIndex({ dateKey: 1 }),
      ordersCollection.createIndex({ firebaseUid: 1 }),
      ordersCollection.createIndex({ customerEmail: 1 }),
      customMenuCollection.createIndex({ id: 1 }, { unique: true }),
      customMenuCollection.createIndex({ updatedAt: -1 }),
      userProfilesCollection.createIndex({ id: 1 }, { unique: true }),
      userProfilesCollection.createIndex({ email: 1 }, { unique: true }),
      userProfilesCollection.createIndex({ createdAt: -1 }),
      customBannerCollection.createIndex({ key: 1 }, { unique: true }),
      bannerMediaCollection.createIndex({ filename: 1 }, { unique: true }),
    ]);

    mongoConnected = true;
    lastMongoError = null;
    console.log(`[MongoDB] Connected successfully to database "${activeDbName}".`);

    // Seed any existing local records that are not yet in MongoDB
    if (seedOrders.length > 0) {
      const orderOps = seedOrders
        .filter((o) => typeof o.orderId === 'string' && o.orderId.trim().length > 0)
        .map((o) => ({
          updateOne: {
            filter: { orderId: String(o.orderId) },
            update: { $setOnInsert: o },
            upsert: true,
          },
        }));
      if (orderOps.length > 0) {
        await ordersCollection.bulkWrite(orderOps, { ordered: false });
      }
    }

    if (seedCustomMenuItems.length > 0) {
      const menuOps = seedCustomMenuItems
        .filter((m) => typeof m.id === 'string' && m.id.trim().length > 0)
        .map((m) => ({
          updateOne: {
            filter: { id: String(m.id) },
            update: { $setOnInsert: m },
            upsert: true,
          },
        }));
      if (menuOps.length > 0) {
        await customMenuCollection.bulkWrite(menuOps, { ordered: false });
      }
    }

    if (seedUserProfiles.length > 0) {
      const profileOps = seedUserProfiles
        .filter(
          (u) =>
            typeof u.id === 'string' &&
            u.id.trim().length > 0 &&
            typeof u.email === 'string' &&
            u.email.trim().length > 0
        )
        .map((u) => ({
          updateOne: {
            filter: { email: String(u.email).trim().toLowerCase() },
            update: { $setOnInsert: { ...u, email: String(u.email).trim().toLowerCase() } },
            upsert: true,
          },
        }));
      if (profileOps.length > 0) {
        await userProfilesCollection.bulkWrite(profileOps, { ordered: false });
      }
    }

    const [orders, customMenuItems, userProfiles] = await Promise.all([
      fetchOrdersFromMongo(),
      fetchCustomMenuFromMongo(),
      userProfilesCollection.find({}, { projection: { _id: 0 } }).sort({ createdAt: -1 }).toArray(),
    ]);

    return {
      connected: true,
      orders,
      customMenuItems,
      userProfiles,
    };
  } catch (err: any) {
    mongoConnected = false;
    lastMongoError = redactConnectionSecrets(err?.message || String(err));
    if (client) {
      try {
        await client.close();
      } catch {
        // ignore close errors
      }
      client = null;
    }
    console.warn(
      '[MongoDB] Connection unavailable (falling back to local storage):',
      lastMongoError
    );
    return {
      connected: false,
      orders: seedOrders,
      customMenuItems: seedCustomMenuItems,
      userProfiles: seedUserProfiles,
    };
  }
}

export async function fetchOrdersFromMongo(): Promise<MongoCafeOrderDoc[]> {
  if (!ordersCollection || !mongoConnected) return [];
  const docs = await ordersCollection
    .find({}, { projection: { _id: 0 } })
    .sort({ createdAt: -1 })
    .toArray();
  return docs;
}

export async function upsertOrderInMongo(order: MongoCafeOrderDoc): Promise<void> {
  if (!ordersCollection || !mongoConnected) return;
  const orderId = String(order.orderId).trim();
  if (!orderId) return;
  await ordersCollection.updateOne(
    { orderId },
    { $set: { ...order, orderId } },
    { upsert: true }
  );
}

export async function updateOrderStatusInMongo(
  orderId: string,
  status: 'pending' | 'confirmed'
): Promise<boolean> {
  if (!ordersCollection || !mongoConnected) return false;
  const cleanId = String(orderId).trim();
  if (!cleanId) return false;
  const res = await ordersCollection.updateOne(
    { orderId: cleanId },
    { $set: { status } }
  );
  return res.matchedCount > 0;
}

export async function deleteOrderFromMongo(orderId: string): Promise<boolean> {
  if (!ordersCollection || !mongoConnected) return false;
  const cleanId = String(orderId).trim();
  if (!cleanId) return false;
  const res = await ordersCollection.deleteOne({ orderId: cleanId });
  return res.deletedCount > 0;
}

export async function clearOrdersFromMongo(
  dateKey?: string,
  extraOrderIds: string[] = []
): Promise<number> {
  if (!ordersCollection || !mongoConnected) return 0;
  const cleanDateKey = typeof dateKey === 'string' ? dateKey.trim() : '';
  const cleanIds = extraOrderIds.map((id) => String(id).trim()).filter(Boolean);
  let filter: Record<string, any> = {};
  if (cleanDateKey && cleanIds.length > 0) {
    filter = { $or: [{ dateKey: cleanDateKey }, { orderId: { $in: cleanIds } }] };
  } else if (cleanDateKey) {
    filter = { dateKey: cleanDateKey };
  } else if (cleanIds.length > 0) {
    filter = { orderId: { $in: cleanIds } };
  }
  const res = await ordersCollection.deleteMany(filter);
  return res.deletedCount || 0;
}

export async function fetchCustomMenuFromMongo(): Promise<MongoCustomMenuItemDoc[]> {
  if (!customMenuCollection || !mongoConnected) return [];
  const docs = await customMenuCollection
    .find({}, { projection: { _id: 0 } })
    .sort({ updatedAt: -1 })
    .toArray();
  return docs;
}

export async function upsertCustomMenuItemsInMongo(
  items: MongoCustomMenuItemDoc[]
): Promise<void> {
  if (!customMenuCollection || !mongoConnected || items.length === 0) return;
  const ops = items
    .filter((item) => typeof item.id === 'string' && item.id.trim().length > 0)
    .map((item) => ({
      updateOne: {
        filter: { id: String(item.id).trim() },
        update: { $set: { ...item, id: String(item.id).trim() } },
        upsert: true,
      },
    }));
  if (ops.length > 0) {
    await customMenuCollection.bulkWrite(ops, { ordered: false });
  }
}

export async function deleteCustomMenuItemFromMongo(itemId: string): Promise<boolean> {
  if (!customMenuCollection || !mongoConnected) return false;
  const cleanId = String(itemId).trim();
  if (!cleanId) return false;
  const res = await customMenuCollection.deleteOne({ id: cleanId });
  return res.deletedCount > 0;
}

export function toPublicUserProfile(doc: MongoUserProfileDoc): PublicUserProfileDoc {
  const { passwordHash: _ignored, ...rest } = doc;
  return rest;
}

export async function fetchUserProfilesFromMongo(): Promise<PublicUserProfileDoc[]> {
  if (!userProfilesCollection || !mongoConnected) return [];
  const docs = await userProfilesCollection
    .find({}, { projection: { _id: 0, passwordHash: 0 } })
    .sort({ createdAt: -1 })
    .toArray();
  return docs;
}

export async function findUserProfileByEmailFromMongo(
  email: string
): Promise<MongoUserProfileDoc | null> {
  if (!userProfilesCollection || !mongoConnected) return null;
  const normalized = String(email).trim().toLowerCase();
  if (!normalized) return null;
  const doc = await userProfilesCollection.findOne(
    { email: normalized },
    { projection: { _id: 0 } }
  );
  return doc || null;
}

export async function findUserProfileByIdFromMongo(
  id: string
): Promise<MongoUserProfileDoc | null> {
  if (!userProfilesCollection || !mongoConnected) return null;
  const cleanId = String(id).trim();
  if (!cleanId) return null;
  const doc = await userProfilesCollection.findOne(
    { id: cleanId },
    { projection: { _id: 0 } }
  );
  return doc || null;
}

export async function upsertUserProfileInMongo(doc: MongoUserProfileDoc): Promise<void> {
  if (!userProfilesCollection || !mongoConnected) return;
  const cleanId = String(doc.id).trim();
  const normalizedEmail = String(doc.email).trim().toLowerCase();
  if (!cleanId || !normalizedEmail) return;
  await userProfilesCollection.updateOne(
    { id: cleanId },
    { $set: { ...doc, id: cleanId, email: normalizedEmail } },
    { upsert: true }
  );
}

export async function deleteUserProfileFromMongo(userId: string): Promise<boolean> {
  if (!userProfilesCollection || !mongoConnected) return false;
  const cleanId = String(userId).trim();
  if (!cleanId) return false;
  const res = await userProfilesCollection.deleteOne({ id: cleanId });
  return res.deletedCount > 0;
}

export async function fetchCustomBannerFromMongo(): Promise<MongoCustomBannerDoc | null> {
  if (!customBannerCollection || !mongoConnected) return null;
  const doc = await customBannerCollection.findOne(
    { key: 'hero_banner' },
    { projection: { _id: 0 } }
  );
  return doc || null;
}

export async function upsertCustomBannerInMongo(banner: MongoCustomBannerDoc): Promise<void> {
  if (!customBannerCollection || !mongoConnected) return;
  await customBannerCollection.updateOne(
    { key: 'hero_banner' },
    { $set: { ...banner, key: 'hero_banner' } },
    { upsert: true }
  );
}

export async function deleteCustomBannerFromMongo(): Promise<void> {
  if (!customBannerCollection || !mongoConnected) return;
  await customBannerCollection.deleteOne({ key: 'hero_banner' });
}

export async function saveBannerMediaInMongo(media: MongoBannerMediaDoc): Promise<void> {
  if (!bannerMediaCollection || !mongoConnected) return;
  // Keep below MongoDB 16MB BSON document ceiling (~10MB binary -> ~13.3MB base64)
  if (media.sizeBytes > 10 * 1024 * 1024) return;
  await bannerMediaCollection.updateOne(
    { filename: media.filename },
    { $set: media },
    { upsert: true }
  );
}

export async function fetchBannerMediaFromMongo(
  filename: string
): Promise<MongoBannerMediaDoc | null> {
  if (!bannerMediaCollection || !mongoConnected) return null;
  const doc = await bannerMediaCollection.findOne(
    { filename: String(filename).trim() },
    { projection: { _id: 0 } }
  );
  return doc || null;
}

export async function deleteBannerMediaFromMongo(filename: string): Promise<void> {
  if (!bannerMediaCollection || !mongoConnected) return;
  const clean = String(filename).trim();
  if (!clean) return;
  await bannerMediaCollection.deleteOne({ filename: clean });
}

