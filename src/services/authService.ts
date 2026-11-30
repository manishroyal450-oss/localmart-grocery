export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  contactNumber: string;
  address: string;
  pinCode: string;
  emailVerified?: boolean;
  createdAt: string;
  updatedAt?: string;
}

const LEGACY_USERS_STORAGE_KEY = 'friends4ever_registered_users_v1';
const CURRENT_USER_STORAGE_KEY = 'friends4ever_active_user_v1';
export const USER_PROFILES_UPDATED_EVENT = 'user-profiles-updated';

let inMemoryAuthToken: string | null = null;

export const FIXED_PIN_CODE = '246725';
export const GMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@gmail\.com$/;
export const INDIA_COUNTRY_CODE = '+91';

function sanitizePublicUser(user: any): UserProfile | null {
  if (!user || typeof user !== 'object' || !user.id || !user.email) return null;
  return {
    id: String(user.id),
    fullName: String(user.fullName || 'Guest'),
    email: String(user.email).trim().toLowerCase(),
    contactNumber: String(user.contactNumber || ''),
    address: String(user.address || ''),
    pinCode: String(user.pinCode || FIXED_PIN_CODE),
    emailVerified: Boolean(user.emailVerified),
    createdAt: String(user.createdAt || new Date().toISOString()),
    updatedAt: user.updatedAt ? String(user.updatedAt) : undefined,
  };
}

function buildAuthHeaders(includeJson = true): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (includeJson) {
    headers['Content-Type'] = 'application/json';
  }
  if (inMemoryAuthToken) {
    headers['Authorization'] = `Bearer ${inMemoryAuthToken}`;
  }
  return headers;
}

function emitUserProfilesUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(USER_PROFILES_UPDATED_EVENT));
  }
}

export function extractIndianTenDigits(input: string): string {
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

export function parseIndianContactNumber(input: string): {
  valid: boolean;
  digits: string;
  formatted: string;
  error?: string;
} {
  const trimmed = (input || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      digits: '',
      formatted: '',
      error: 'Please enter a 10-digit Indian mobile number (+91).',
    };
  }

  // Reject any foreign country code
  if (trimmed.startsWith('+') && !trimmed.startsWith('+91')) {
    return {
      valid: false,
      digits: '',
      formatted: '',
      error: 'Only India country code (+91) is valid.',
    };
  }
  if (trimmed.startsWith('00') && !trimmed.startsWith('0091')) {
    return {
      valid: false,
      digits: '',
      formatted: '',
      error: 'Only India country code (+91) is valid.',
    };
  }

  let body = trimmed;
  if (body.startsWith('+91')) {
    body = body.slice(3);
  } else if (body.startsWith('0091')) {
    body = body.slice(4);
  } else {
    const rawDigits = body.replace(/\D/g, '');
    if (rawDigits.length === 12 && rawDigits.startsWith('91')) {
      body = rawDigits.slice(2);
    }
  }

  const digitsOnly = body.replace(/\D/g, '');
  if (digitsOnly.length > 10) {
    return {
      valid: false,
      digits: digitsOnly,
      formatted: '',
      error: 'Contact number 10 digits se zyada nahi ho sakta (+91 India only).',
    };
  }
  if (digitsOnly.length !== 10) {
    return {
      valid: false,
      digits: digitsOnly,
      formatted: '',
      error: 'Please enter an exact 10-digit mobile number (+91 India code).',
    };
  }

  return {
    valid: true,
    digits: digitsOnly,
    formatted: `${INDIA_COUNTRY_CODE} ${digitsOnly}`,
  };
}

export function getCurrentUser(): UserProfile | null {
  try {
    localStorage.removeItem(LEGACY_USERS_STORAGE_KEY);
    const raw = localStorage.getItem(CURRENT_USER_STORAGE_KEY);
    if (!raw) return null;
    const sanitized = sanitizePublicUser(JSON.parse(raw));
    if (!sanitized) {
      localStorage.removeItem(CURRENT_USER_STORAGE_KEY);
      return null;
    }
    return sanitized;
  } catch (e) {
    console.error('Failed to parse current user:', e);
    return null;
  }
}

export function saveCurrentUser(user: UserProfile | null): void {
  try {
    localStorage.removeItem(LEGACY_USERS_STORAGE_KEY);
    const sanitized = sanitizePublicUser(user);
    if (sanitized) {
      localStorage.setItem(CURRENT_USER_STORAGE_KEY, JSON.stringify(sanitized));
    } else {
      localStorage.removeItem(CURRENT_USER_STORAGE_KEY);
    }
  } catch (e) {
    console.error('Failed to save current user:', e);
  }
}

export async function refreshCurrentUserFromServer(): Promise<UserProfile | null> {
  try {
    const res = await fetch('/api/auth/me', {
      method: 'GET',
      credentials: 'include',
      headers: buildAuthHeaders(false),
      cache: 'no-store',
    });
    if (!res.ok) {
      if (res.status === 404) {
        inMemoryAuthToken = null;
        saveCurrentUser(null);
        return null;
      }
      return getCurrentUser();
    }
    const data = await res.json();
    if (data?.token) {
      inMemoryAuthToken = String(data.token);
    }
    const sanitized = sanitizePublicUser(data?.user);
    if (sanitized) {
      saveCurrentUser(sanitized);
      return sanitized;
    }
    return getCurrentUser();
  } catch {
    return getCurrentUser();
  }
}

export async function registerUser(data: {
  fullName: string;
  email: string;
  contactNumber: string;
  address: string;
  pinCode: string;
  password: string;
}): Promise<{ success: boolean; user?: UserProfile; error?: string }> {
  const normalizedEmail = data.email.trim().toLowerCase();
  const trimmedPassword = data.password.trim();

  if (!data.fullName.trim()) {
    return { success: false, error: 'Please enter your Full Name.' };
  }
  if (!normalizedEmail || !GMAIL_REGEX.test(normalizedEmail)) {
    return {
      success: false,
      error: 'Email address must end with @gmail.com (e.g. yourname@gmail.com).',
    };
  }
  const phoneCheck = parseIndianContactNumber(data.contactNumber);
  if (!phoneCheck.valid) {
    return { success: false, error: phoneCheck.error || 'Please enter a valid 10-digit +91 mobile number.' };
  }
  if (!data.address.trim()) {
    return { success: false, error: 'Please enter your Delivery Address.' };
  }
  const trimmedPinCode = (data.pinCode || FIXED_PIN_CODE).trim();
  if (trimmedPinCode !== FIXED_PIN_CODE) {
    return {
      success: false,
      error: `Pin Code is fixed to ${FIXED_PIN_CODE} only.`,
    };
  }
  if (!/^\d{5}$/.test(trimmedPassword)) {
    return { success: false, error: 'Password must be exactly 5 digits (e.g. 12345).' };
  }

  try {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(true),
      body: JSON.stringify({
        fullName: data.fullName.trim(),
        email: normalizedEmail,
        contactNumber: phoneCheck.formatted,
        address: data.address.trim(),
        pinCode: FIXED_PIN_CODE,
        password: trimmedPassword,
      }),
    });
    const payload = await res.json();
    if (!res.ok || !payload?.success) {
      return { success: false, error: payload?.error || 'Sign up failed. Please try again.' };
    }
    if (payload.token) {
      inMemoryAuthToken = String(payload.token);
    }
    const newUser = sanitizePublicUser(payload.user);
    if (!newUser) {
      return { success: false, error: 'Invalid profile response from server.' };
    }
    saveCurrentUser(newUser);
    emitUserProfilesUpdated();
    return { success: true, user: newUser };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to connect to MongoDB server for registration.',
    };
  }
}

export async function loginUser(
  email: string,
  password: string
): Promise<{ success: boolean; user?: UserProfile; error?: string }> {
  const normalizedEmail = email.trim().toLowerCase();
  const trimmedPassword = password.trim();

  if (!normalizedEmail || !GMAIL_REGEX.test(normalizedEmail)) {
    return {
      success: false,
      error: 'Please enter a valid Email ending with @gmail.com.',
    };
  }
  if (!/^\d{5}$/.test(trimmedPassword)) {
    return { success: false, error: 'Password must be exactly 5 digits.' };
  }

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: buildAuthHeaders(true),
      body: JSON.stringify({ email: normalizedEmail, password: trimmedPassword }),
    });
    const payload = await res.json();
    if (!res.ok || !payload?.success) {
      return {
        success: false,
        error: payload?.error || 'Login failed. Please check your email and 5-digit password.',
      };
    }
    if (payload.token) {
      inMemoryAuthToken = String(payload.token);
    }
    const user = sanitizePublicUser(payload.user);
    if (!user) {
      return { success: false, error: 'Invalid user profile response.' };
    }
    saveCurrentUser(user);
    return { success: true, user };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to connect to server for login.',
    };
  }
}

export async function updateUserProfile(
  userId: string,
  updates: Partial<Omit<UserProfile, 'id' | 'createdAt'>> & { password?: string }
): Promise<{ success: boolean; user?: UserProfile; error?: string }> {
  if (updates.email !== undefined) {
    const normalizedEditEmail = updates.email.trim().toLowerCase();
    if (!GMAIL_REGEX.test(normalizedEditEmail)) {
      return {
        success: false,
        error: 'Email address must end with @gmail.com (e.g. yourname@gmail.com).',
      };
    }
  }

  let formattedContact = updates.contactNumber;
  if (updates.contactNumber !== undefined) {
    const phoneCheck = parseIndianContactNumber(updates.contactNumber);
    if (!phoneCheck.valid) {
      return {
        success: false,
        error: phoneCheck.error || 'Please enter a valid 10-digit +91 mobile number.',
      };
    }
    formattedContact = phoneCheck.formatted;
  }

  if (updates.pinCode !== undefined && updates.pinCode.trim() !== FIXED_PIN_CODE) {
    return { success: false, error: `Pin Code is fixed to ${FIXED_PIN_CODE} only.` };
  }

  const trimmedPassword = updates.password ? updates.password.trim() : '';
  if (trimmedPassword && !/^\d{5}$/.test(trimmedPassword)) {
    return { success: false, error: 'New password must be exactly 5 digits.' };
  }

  try {
    const res = await fetch('/api/auth/profile', {
      method: 'PUT',
      credentials: 'include',
      headers: buildAuthHeaders(true),
      body: JSON.stringify({
        userId,
        fullName: updates.fullName?.trim(),
        email: updates.email?.trim().toLowerCase(),
        contactNumber: formattedContact,
        address: updates.address?.trim(),
        pinCode: FIXED_PIN_CODE,
        password: trimmedPassword || undefined,
      }),
    });
    const payload = await res.json();
    if (!res.ok || !payload?.success) {
      return { success: false, error: payload?.error || 'Failed to update profile.' };
    }
    if (payload.token) {
      inMemoryAuthToken = String(payload.token);
    }
    const updatedUser = sanitizePublicUser(payload.user);
    if (!updatedUser) {
      return { success: false, error: 'Invalid profile update response.' };
    }
    saveCurrentUser(updatedUser);
    emitUserProfilesUpdated();
    return { success: true, user: updatedUser };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to update profile on MongoDB.',
    };
  }
}

export async function fetchAdminUserProfiles(): Promise<UserProfile[]> {
  try {
    const res = await fetch('/api/admin/user-profiles', { cache: 'no-store' });
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data?.profiles)) return [];
    return data.profiles
      .map(sanitizePublicUser)
      .filter((u: UserProfile | null): u is UserProfile => Boolean(u));
  } catch (err) {
    console.warn('Failed to fetch admin user profiles:', err);
    return [];
  }
}

export async function deleteAdminUserProfile(userId: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/admin/user-profiles/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    });
    if (!res.ok) return false;
    emitUserProfilesUpdated();
    return true;
  } catch (err) {
    console.warn('Failed to delete admin user profile:', err);
    return false;
  }
}

export function logoutUser(): void {
  inMemoryAuthToken = null;
  saveCurrentUser(null);
  fetch('/api/auth/logout', {
    method: 'POST',
    credentials: 'include',
    headers: buildAuthHeaders(false),
  }).catch(() => {});
}

export async function sendEmailOtp(
  email: string,
  fullName?: string
): Promise<{
  success: boolean;
  deliveryMode?: 'email' | 'preview';
  previewOtp?: string;
  message?: string;
  error?: string;
}> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !GMAIL_REGEX.test(normalizedEmail)) {
    return {
      success: false,
      error: 'Email address must end with @gmail.com (e.g. yourname@gmail.com).',
    };
  }

  try {
    const res = await fetch('/api/auth/send-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: normalizedEmail, fullName: fullName || '' }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || 'Failed to send 3-digit OTP.' };
    }
    return data;
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to connect to OTP service.',
    };
  }
}

export async function verifyEmailOtp(
  email: string,
  otp: string
): Promise<{
  success: boolean;
  verified?: boolean;
  message?: string;
  error?: string;
}> {
  const normalizedEmail = email.trim().toLowerCase();
  const trimmedOtp = otp.trim();

  if (!normalizedEmail || !GMAIL_REGEX.test(normalizedEmail)) {
    return { success: false, error: 'Please enter a valid @gmail.com address.' };
  }
  if (!/^\d{3}$/.test(trimmedOtp)) {
    return { success: false, error: 'Please enter a valid 3-digit OTP.' };
  }

  try {
    const res = await fetch('/api/auth/verify-otp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: normalizedEmail, otp: trimmedOtp }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      return { success: false, error: data.error || 'Invalid 3-digit OTP.' };
    }
    return data;
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unable to verify OTP.',
    };
  }
}
