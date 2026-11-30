import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
} from 'firebase/firestore';
import { db, OperationType, handleFirestoreError } from '../firebase';
import { MenuItem } from '../types';

export const CUSTOM_MENU_STORAGE_KEY = 'friends4ever_custom_menu_items_v1';
export const CUSTOM_MENU_UPDATED_EVENT = 'custom-menu-updated';

// Synchronized verbatim with firebase-blueprint.json & firestore.rules
export const CUSTOM_MENU_LIMITS = {
  ITEM_ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  ITEM_ID_MAX: 64,
  CATEGORY_MAX: 80,
  NAME_MAX: 120,
  PRICE_MAX: 16,
  DESCRIPTION_MAX: 300,
  IMAGE_URL_MAX: 250000,
} as const;

export interface CustomMenuItemRecord extends MenuItem {
  createdAt?: string;
  updatedAt?: string;
  syncedToFirestore?: boolean;
}

function cleanPriceString(val: unknown): string {
  if (val === null || val === undefined) return '';
  const cleaned = String(val).replace(/[^\d.]/g, '').trim();
  return cleaned.slice(0, CUSTOM_MENU_LIMITS.PRICE_MAX);
}

function timestampToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string' && val.trim()) {
    return val;
  }
  return new Date().toISOString();
}

export function loadLocalCustomMenuItems(): CustomMenuItemRecord[] {
  try {
    const raw = localStorage.getItem(CUSTOM_MENU_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalCustomMenuItems(items: CustomMenuItemRecord[]): void {
  try {
    localStorage.setItem(CUSTOM_MENU_STORAGE_KEY, JSON.stringify(items));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(CUSTOM_MENU_UPDATED_EVENT));
    }
  } catch (err) {
    console.warn('Failed to save custom menu items locally:', err);
  }
}

export function mergeCustomMenuLists(
  baseList: CustomMenuItemRecord[],
  incomingList: CustomMenuItemRecord[]
): CustomMenuItemRecord[] {
  const map = new Map<string, CustomMenuItemRecord>();
  for (const item of baseList) {
    map.set(item.id, item);
  }
  for (const item of incomingList) {
    const prev = map.get(item.id);
    map.set(item.id, prev ? { ...prev, ...item } : item);
  }
  return Array.from(map.values()).sort(
    (a, b) =>
      new Date(b.updatedAt || b.createdAt || 0).getTime() -
      new Date(a.updatedAt || a.createdAt || 0).getTime()
  );
}

export function mergeSheetAndCustomMenuItems(
  sheetItems: MenuItem[],
  customItems: CustomMenuItemRecord[]
): MenuItem[] {
  if (!customItems || customItems.length === 0) return sheetItems;
  const map = new Map<string, MenuItem>();
  // Put owner-added custom items first so newly added dishes are immediately visible
  for (const c of customItems) {
    map.set(c.id, {
      ...c,
      isVeg: true,
      isAvailable: true,
    });
  }
  for (const s of sheetItems) {
    if (!map.has(s.id)) {
      map.set(s.id, s);
    }
  }
  return Array.from(map.values());
}

export async function compressMenuImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Image file read failed.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const MAX_DIM = 560;
        let width = img.width;
        let height = img.height;
        if (width > MAX_DIM || height > MAX_DIM) {
          if (width >= height) {
            height = Math.round((height * MAX_DIM) / width);
            width = MAX_DIM;
          } else {
            width = Math.round((width * MAX_DIM) / height);
            height = MAX_DIM;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        let quality = 0.78;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length > 220000 && quality > 0.35) {
          quality -= 0.1;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }

        if (dataUrl.length > CUSTOM_MENU_LIMITS.IMAGE_URL_MAX) {
          reject(new Error('Image bahut badi hai. Chhoti image upload karein.'));
          return;
        }
        resolve(dataUrl);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export async function saveCustomMenuItemToFirestore(
  item: CustomMenuItemRecord,
  firebaseUser: User | null
): Promise<boolean> {
  if (!firebaseUser?.uid || !firebaseUser.emailVerified) {
    return false;
  }

  const itemId = (item.id || '').trim().slice(0, CUSTOM_MENU_LIMITS.ITEM_ID_MAX);
  const category = (item.category || '').trim().slice(0, CUSTOM_MENU_LIMITS.CATEGORY_MAX);
  const name = (item.name || '').trim().slice(0, CUSTOM_MENU_LIMITS.NAME_MAX);
  const halfPrice = cleanPriceString(item.halfPrice);
  const mediumPrice = cleanPriceString(item.mediumPrice);
  const fullPrice = cleanPriceString(item.fullPrice);
  const description = (item.notes || item.description || '')
    .trim()
    .slice(0, CUSTOM_MENU_LIMITS.DESCRIPTION_MAX);
  const imageUrl = (item.imageUrl || '').trim().slice(0, CUSTOM_MENU_LIMITS.IMAGE_URL_MAX);

  if (
    !CUSTOM_MENU_LIMITS.ITEM_ID_PATTERN.test(itemId) ||
    itemId.length < 3 ||
    !category ||
    !name ||
    (!halfPrice && !mediumPrice && !fullPrice)
  ) {
    throw new Error('Category, Item Name aur kam se kam ek Price (Half/Medium/Full) bharna zaroori hai.');
  }

  const docPath = `customMenuItems/${itemId}`;
  const ref = doc(db, 'customMenuItems', itemId);

  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        itemId,
        category,
        name,
        halfPrice,
        mediumPrice,
        fullPrice,
        description,
        imageUrl,
        createdByUid: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        category,
        name,
        halfPrice,
        mediumPrice,
        fullPrice,
        description,
        imageUrl,
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export async function deleteCustomMenuItemFromFirestore(itemId: string): Promise<void> {
  const cleanId = (itemId || '').trim();
  if (!CUSTOM_MENU_LIMITS.ITEM_ID_PATTERN.test(cleanId) || cleanId.length < 3) {
    return;
  }
  const docPath = `customMenuItems/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'customMenuItems', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export function subscribeToCustomMenuItemsFirestore(
  onItems: (items: CustomMenuItemRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'customMenuItems';
  const q = query(collection(db, path));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: CustomMenuItemRecord[] = snapshot.docs.map((d) => {
        const data = d.data();
        const desc = String(data.description || '');
        return {
          id: String(data.itemId || d.id),
          category: String(data.category || 'Specials'),
          name: String(data.name || 'Item'),
          halfPrice: data.halfPrice ? String(data.halfPrice) : null,
          mediumPrice: data.mediumPrice ? String(data.mediumPrice) : null,
          fullPrice: data.fullPrice ? String(data.fullPrice) : null,
          notes: desc || null,
          description: desc || undefined,
          imageUrl: data.imageUrl ? String(data.imageUrl) : null,
          isVeg: true,
          isAvailable: true,
          createdAt: timestampToIso(data.createdAt),
          updatedAt: timestampToIso(data.updatedAt),
          syncedToFirestore: true,
        };
      });
      onItems(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function fetchCustomMenuItems(): Promise<CustomMenuItemRecord[]> {
  const local = loadLocalCustomMenuItems();
  let serverItems: CustomMenuItemRecord[] = [];
  try {
    const res = await fetch('/api/custom-menu-items', { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.items)) {
        serverItems = data.items;
      }
    }
  } catch (err) {
    console.warn('Could not fetch /api/custom-menu-items, using local cache:', err);
  }
  const merged = mergeCustomMenuLists(local, serverItems);
  if (merged.length > 0 || local.length > 0) {
    try {
      localStorage.setItem(CUSTOM_MENU_STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // ignore
    }
  }
  return merged;
}

export async function saveCustomMenuItemsBatch(
  itemsToSave: Array<{
    id: string;
    category: string;
    name: string;
    halfPrice: string;
    mediumPrice: string;
    fullPrice: string;
    description: string;
    imageUrl: string;
  }>,
  firebaseUser: User | null,
  isFirebaseAdmin: boolean
): Promise<CustomMenuItemRecord[]> {
  const now = new Date().toISOString();
  const normalizedList: CustomMenuItemRecord[] = itemsToSave.map((raw) => {
    const cleanId =
      (raw.id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '') ||
      `custom-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const desc = (raw.description || '').trim().slice(0, CUSTOM_MENU_LIMITS.DESCRIPTION_MAX);
    return {
      id: cleanId.slice(0, CUSTOM_MENU_LIMITS.ITEM_ID_MAX),
      category: raw.category.trim().slice(0, CUSTOM_MENU_LIMITS.CATEGORY_MAX),
      name: raw.name.trim().slice(0, CUSTOM_MENU_LIMITS.NAME_MAX),
      halfPrice: cleanPriceString(raw.halfPrice) || null,
      mediumPrice: cleanPriceString(raw.mediumPrice) || null,
      fullPrice: cleanPriceString(raw.fullPrice) || null,
      notes: desc || null,
      description: desc || undefined,
      imageUrl: (raw.imageUrl || '').trim().slice(0, CUSTOM_MENU_LIMITS.IMAGE_URL_MAX) || null,
      isVeg: true,
      isAvailable: true,
      createdAt: now,
      updatedAt: now,
      syncedToFirestore: isFirebaseAdmin && Boolean(firebaseUser?.emailVerified),
    };
  });

  if (isFirebaseAdmin && firebaseUser?.emailVerified) {
    for (const item of normalizedList) {
      await saveCustomMenuItemToFirestore(item, firebaseUser);
    }
  }

  const existingLocal = loadLocalCustomMenuItems();
  const merged = mergeCustomMenuLists(existingLocal, normalizedList);
  saveLocalCustomMenuItems(merged);

  try {
    await fetch('/api/custom-menu-items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: normalizedList }),
    });
  } catch (err) {
    console.warn('Failed to save custom menu items to server:', err);
  }

  return merged;
}

export async function deleteCustomMenuItem(
  itemId: string,
  isFirebaseAdmin: boolean
): Promise<CustomMenuItemRecord[]> {
  if (isFirebaseAdmin) {
    await deleteCustomMenuItemFromFirestore(itemId);
  }

  const existingLocal = loadLocalCustomMenuItems();
  const updated = existingLocal.filter((m) => m.id !== itemId);
  saveLocalCustomMenuItems(updated);

  try {
    await fetch(`/api/custom-menu-items/${encodeURIComponent(itemId)}`, {
      method: 'DELETE',
    });
  } catch (err) {
    console.warn('Failed to delete custom menu item on server:', err);
  }

  return updated;
}
