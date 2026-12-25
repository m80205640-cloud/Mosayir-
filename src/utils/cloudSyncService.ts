import {
  type User,
  createUserWithEmailAndPassword,
  getRedirectResult,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromCache,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  authPersistenceReady,
  db,
  googleProvider,
  handleFirestoreError,
  isFirestoreTransientOfflineError,
} from '../lib/firebase';
import type {
  AppState,
  ArchivedClassInfo,
  ArchivedRoomInfo,
  ArchivedStudentInfo,
  AuditLogAction,
  AuditLogEntry,
  DailyRecord,
  NoticeStage,
  PeriodCheckInfo,
  ScheduleSlot,
  Student,
  StudentAbsenceEntry,
  Supervisor,
  SupervisorAbsenceEntry,
  Teacher,
  TeacherAbsenceEntry,
  TeacherSubstitution,
} from '../types/attendance';
import {
  computeShiftAndHoursFromPeriods,
  getActiveSubstitutionsForDate,
  getSlotSecondaryTeacherId,
  getSlotTeacherId,
  getTodayISO,
  matchOfficialStaffMember,
  resolveAssignments,
  resolveClassSchedules,
  resolveTeachers,
} from './attendanceLogic';
import {
  computeSecretKeyFingerprint,
  decryptJsonPayload,
  encryptJsonPayload,
  generateSchoolSecretKey,
  normalizeSecretKeyInput,
} from './e2eeCrypto';

export const SCHOOL_WORKSPACE_ID = 'abou-bakr-2-oran';
export const BOOTSTRAP_ADMIN_EMAIL = 'm80205640@gmail.com';
export const PRIMARY_OWNER_UID = 'xhyTPrKi1PPaQdkZ72fTssOFcan1';
export const PRIMARY_OWNER_STAFF_EMAIL = 'st_332177ecbde2a0b8@staff.abou-bakr-2-oran.dz';
export const E2EE_SECRET_KEY_STORAGE = 'cem_e2ee_secret_key_v1';
export const SENDER_LABEL_STORAGE = 'cem_sync_sender_name';
export const SHARED_CLOUD_APP_URL =
  'https://ais-pre-ng2qalayrrt6bpl5wwqvdr-477056185535.europe-west2.run.app';
export const PUBLIC_CLOUD_APP_URL = SHARED_CLOUD_APP_URL;

export function getActiveWebOrigin(): string {
  if (typeof window !== 'undefined' && window.location) {
    const { protocol, hostname, origin } = window.location;
    const isHttp = protocol === 'http:' || protocol === 'https:';
    const isLoopback =
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '0.0.0.0';
    if (isHttp && !isLoopback && origin && origin !== 'null') {
      return origin;
    }
  }
  return SHARED_CLOUD_APP_URL;
}

export function isNativeAndroidWebView(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } };
  if (win.Capacitor?.isNativePlatform?.()) return true;
  return /android/i.test(navigator.userAgent) && /; wv\)/i.test(navigator.userAgent);
}

export interface CloudWorkspaceDoc {
  schoolId: string;
  ownerUid: string;
  schoolTitle: string;
  keyFingerprint: string;
  apkAdminUid?: string;
}

export type CloudMemberRole = 'admin' | 'staff_admin' | 'collector';

export interface MemberPermissions {
  recordStudentAbsences: boolean;
  bypassDutyLock: boolean;
  viewDailyReport: boolean;
  manageStaffAbsences: boolean;
  manageNoticesAndYesterday: boolean;
  manageStudentsAndRoster: boolean;
  manageRoomsAndSchedules: boolean;
  viewTeacherNotes: boolean;
}

export const MEMBER_PERMISSION_ITEMS: Array<{
  key: keyof MemberPermissions;
  label: string;
  description: string;
}> = [
  {
    key: 'recordStudentAbsences',
    label: 'تسجيل وتبرير غياب التلاميذ',
    description: 'تسجيل الغياب اليومي وتبرير أو تأكيد مواصلة غياب التلاميذ في الحصص.',
  },
  {
    key: 'bypassDutyLock',
    label: 'كل القاعات وخارج توقيت الأستاذ',
    description: 'فتح جميع قاعات المؤسسة بدون التقييد بجدول الأستاذ وأوقات دوامه.',
  },
  {
    key: 'viewDailyReport',
    label: 'رؤية التقرير اليومي وPDF',
    description: 'معاينة التقرير اليومي A4، النسخ، الطباعة وحفظ ملف PDF.',
  },
  {
    key: 'manageStaffAbsences',
    label: 'تعديل غياب الأساتذة والمشرفين',
    description: 'تسجيل وتعديل غيابات الأساتذة والمشرفين والملاحظات الإدارية.',
  },
  {
    key: 'manageNoticesAndYesterday',
    label: 'متابعة الإشعارات وغائبو الأمس',
    description: 'تسيير تبويب المتابعة، تبرير غيابات الأمس وتسجيل الإشعارات والشطب.',
  },
  {
    key: 'manageStudentsAndRoster',
    label: 'إدارة قوائم التلاميذ',
    description: 'إضافة التلاميذ، نقلهم بين الأقسام، تعديل الصفة واستيراد القوائم.',
  },
  {
    key: 'manageRoomsAndSchedules',
    label: 'تعديل القاعات والجداول الأسبوعية',
    description: 'تغيير قاعات الأساتذة، تعديل الإسناد واستعمالات الزمن.',
  },
  {
    key: 'viewTeacherNotes',
    label: 'رؤية والرد على ملاحظات الأساتذة',
    description: 'السماح بمشاهدة رسائل الأساتذة والرد عليها أو إرسال ملاحظة لأستاذ معيّن.',
  },
];

export function getDefaultPermissionsForRole(
  role: CloudMemberRole,
  options?: { bypassDutyLock?: boolean }
): MemberPermissions {
  if (role === 'admin') {
    return {
      recordStudentAbsences: true,
      bypassDutyLock: true,
      viewDailyReport: true,
      manageStaffAbsences: true,
      manageNoticesAndYesterday: true,
      manageStudentsAndRoster: true,
      manageRoomsAndSchedules: true,
      viewTeacherNotes: true,
    };
  }
  if (role === 'staff_admin') {
    return {
      recordStudentAbsences: true,
      bypassDutyLock: true,
      viewDailyReport: true,
      manageStaffAbsences: true,
      manageNoticesAndYesterday: true,
      manageStudentsAndRoster: true,
      manageRoomsAndSchedules: false,
      viewTeacherNotes: true,
    };
  }
  return {
    recordStudentAbsences: true,
    bypassDutyLock: !!options?.bypassDutyLock,
    viewDailyReport: false,
    manageStaffAbsences: false,
    manageNoticesAndYesterday: false,
    manageStudentsAndRoster: false,
    manageRoomsAndSchedules: false,
    viewTeacherNotes: false,
  };
}

export function resolveMemberPermissions(
  member: CloudMemberDoc | null,
  isAdminUser: boolean
): MemberPermissions {
  if (isAdminUser) return getDefaultPermissionsForRole('admin');
  if (!member || member.status !== 'approved') {
    return {
      recordStudentAbsences: false,
      bypassDutyLock: false,
      viewDailyReport: false,
      manageStaffAbsences: false,
      manageNoticesAndYesterday: false,
      manageStudentsAndRoster: false,
      manageRoomsAndSchedules: false,
      viewTeacherNotes: false,
    };
  }
  const base = getDefaultPermissionsForRole(member.role);
  if (!member.permissions) return base;
  return {
    recordStudentAbsences: !!member.permissions.recordStudentAbsences,
    bypassDutyLock: !!member.permissions.bypassDutyLock,
    viewDailyReport: !!member.permissions.viewDailyReport,
    manageStaffAbsences: !!member.permissions.manageStaffAbsences,
    manageNoticesAndYesterday: !!member.permissions.manageNoticesAndYesterday,
    manageStudentsAndRoster: !!member.permissions.manageStudentsAndRoster,
    manageRoomsAndSchedules: !!member.permissions.manageRoomsAndSchedules,
    viewTeacherNotes:
      typeof member.permissions.viewTeacherNotes === 'boolean'
        ? member.permissions.viewTeacherNotes
        : member.role === 'admin' || member.role === 'staff_admin' || !!member.permissions.manageNoticesAndYesterday,
  };
}

export function deriveRoleFromPermissions(perms: MemberPermissions): CloudMemberRole {
  if (
    perms.viewDailyReport ||
    perms.manageStaffAbsences ||
    perms.manageNoticesAndYesterday ||
    perms.manageStudentsAndRoster ||
    perms.manageRoomsAndSchedules
  ) {
    return 'staff_admin';
  }
  return 'collector';
}

export interface CloudMemberDoc {
  uid: string;
  schoolId: string;
  schoolOwnerUid: string;
  apkAdminUid?: string;
  displayLabel: string;
  role: CloudMemberRole;
  status: 'pending' | 'approved' | 'revoked';
  permissions?: MemberPermissions;
  assignedClasses?: string[];
  pinCipher?: string;
  recoveryRequest?: boolean;
}

export function loadStoredSecretKey(): string {
  try {
    const saved = localStorage.getItem(E2EE_SECRET_KEY_STORAGE);
    if (saved && saved.trim()) return normalizeSecretKeyInput(saved);
  } catch {
    // ignore
  }
  return '';
}

export function saveStoredSecretKey(secretKey: string): void {
  try {
    const clean = normalizeSecretKeyInput(secretKey);
    if (clean) {
      localStorage.setItem(E2EE_SECRET_KEY_STORAGE, clean);
    } else {
      localStorage.removeItem(E2EE_SECRET_KEY_STORAGE);
    }
  } catch {
    // ignore storage limits
  }
}

export function loadStoredSenderLabel(fallbackName?: string | null): string {
  try {
    const saved = localStorage.getItem(SENDER_LABEL_STORAGE)?.trim();
    if (saved) return saved.slice(0, 80);
  } catch {
    // ignore
  }
  const cleanFallback = (fallbackName || '').trim();
  return cleanFallback ? cleanFallback.slice(0, 80) : 'موظف الغيابات';
}

export function isPasswordStaffUser(user?: User | null): boolean {
  if (!user) return false;
  return (
    user.providerData?.some((p) => p.providerId === 'password') ||
    (user.email || '').endsWith('@staff.abou-bakr-2-oran.dz')
  );
}

export function isCloudUserReadyAuth(user?: User | null): boolean {
  if (!user) return false;
  return !!user.emailVerified || isPasswordStaffUser(user);
}

export function isBootstrappedAdminEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === BOOTSTRAP_ADMIN_EMAIL;
}

export function isPrimaryOwnerUser(user?: User | null): boolean {
  if (!user) return false;
  return (
    user.uid === PRIMARY_OWNER_UID ||
    (user.email || '').trim().toLowerCase() === PRIMARY_OWNER_STAFF_EMAIL
  );
}

export function isBootstrappedOwnerUser(user?: User | null): boolean {
  if (!user) return false;
  return (isBootstrappedAdminEmail(user.email) && !!user.emailVerified) || isPrimaryOwnerUser(user);
}

export function normalizeStaffLoginName(rawName: string): string {
  return rawName
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function computeStaffSlug(staffName: string): string {
  const normalized = normalizeStaffLoginName(staffName);
  const bytes = new TextEncoder().encode(normalized);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < bytes.length; i += 1) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= bytes[bytes.length - 1 - i] ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export function buildStaffLoginEmail(staffName: string): string {
  return `st_${computeStaffSlug(staffName)}@staff.abou-bakr-2-oran.dz`;
}

export function buildStaffRecoveryEmail(staffName: string): string {
  const slug = computeStaffSlug(staffName);
  const nonce = Date.now().toString(36);
  return `st_${slug}_r${nonce}@staff.abou-bakr-2-oran.dz`;
}

function getStaffLoginEmailStorageKey(staffName: string): string {
  return `cem_staff_login_email_${computeStaffSlug(staffName)}`;
}

export function getStoredStaffLoginEmail(staffName: string): string {
  const defaultEmail = buildStaffLoginEmail(staffName);
  const slugPrefix = `st_${computeStaffSlug(staffName)}`;
  try {
    const saved = localStorage.getItem(getStaffLoginEmailStorageKey(staffName))?.trim();
    if (
      saved &&
      saved.startsWith(slugPrefix) &&
      saved.endsWith('@staff.abou-bakr-2-oran.dz')
    ) {
      return saved;
    }
  } catch {
    // ignore storage read error
  }
  return defaultEmail;
}

function saveStoredStaffLoginEmail(staffName: string, email: string): void {
  try {
    localStorage.setItem(getStaffLoginEmailStorageKey(staffName), email);
  } catch {
    // ignore storage quota errors
  }
}

export async function encryptPinBackup(
  secretKey: string,
  pin: string
): Promise<string | undefined> {
  const cleanPin = pin.trim();
  const cleanKey = normalizeSecretKeyInput(secretKey);
  if (!cleanPin || !cleanKey) return undefined;
  try {
    const encrypted = await encryptJsonPayload(cleanKey, { p: cleanPin });
    const combined = `${encrypted.iv}.${encrypted.ciphertext}`;
    if (combined.length >= 16 && combined.length <= 256 && /^[A-Za-z0-9_.\-]+$/.test(combined)) {
      return combined;
    }
  } catch {
    // non-fatal if SubtleCrypto unavailable in insecure context
  }
  return undefined;
}

export async function decryptPinBackup(
  secretKey: string,
  pinCipher?: string,
  legacySecretKey?: string
): Promise<string | null> {
  if (!pinCipher || !pinCipher.includes('.')) return null;
  const dotIdx = pinCipher.indexOf('.');
  const iv = pinCipher.slice(0, dotIdx);
  const ciphertext = pinCipher.slice(dotIdx + 1);
  if (!iv || !ciphertext) return null;
  const keysToTry = Array.from(
    new Set([
      normalizeSecretKeyInput(secretKey),
      normalizeSecretKeyInput(legacySecretKey || ''),
    ])
  ).filter(Boolean);
  for (const key of keysToTry) {
    try {
      const parsed = await decryptJsonPayload<{ p?: string }>(key, iv, ciphertext);
      if (parsed && typeof parsed.p === 'string' && parsed.p.length > 0) {
        return parsed.p;
      }
    } catch {
      // try next key
    }
  }
  return null;
}

function mapFirebaseAuthError(err: unknown): Error {
  const code = (err as { code?: string })?.code || '';
  if (code === 'auth/operation-not-allowed') return new Error('EMAIL_AUTH_DISABLED');
  if (code === 'auth/email-already-in-use') return new Error('NAME_ALREADY_REGISTERED');
  if (
    code === 'auth/user-not-found' ||
    code === 'auth/wrong-password' ||
    code === 'auth/invalid-credential'
  ) {
    return new Error('AUTH_NOT_FOUND_OR_WRONG_PIN');
  }
  if (code === 'auth/weak-password') return new Error('PIN_TOO_SHORT');
  if (code === 'auth/too-many-requests') return new Error('TOO_MANY_REQUESTS');
  if (code === 'auth/network-request-failed') return new Error('NETWORK_ERROR');
  return err instanceof Error ? err : new Error(String(err));
}

export async function signInWithStaffNameAndPin(params: {
  staffName: string;
  pin: string;
  mode?: 'auto' | 'signin' | 'register' | 'recovery';
  allowAutoRegister?: boolean;
}): Promise<{ user: User; isRecovery: boolean }> {
  const cleanName = params.staffName.trim().slice(0, 80);
  const cleanPin = params.pin.trim();
  const mode = params.mode || 'auto';
  if (cleanName.length < 2) {
    throw new Error('NAME_TOO_SHORT');
  }
  if (cleanPin.length < 6) {
    throw new Error('PIN_TOO_SHORT');
  }

  await authPersistenceReady;

  const defaultEmail = buildStaffLoginEmail(cleanName);
  const storedEmail = getStoredStaffLoginEmail(cleanName);
  try {
    localStorage.setItem(SENDER_LABEL_STORAGE, cleanName);
  } catch {
    // ignore
  }

  try {
    if (mode === 'recovery') {
      const recoveryEmail = buildStaffRecoveryEmail(cleanName);
      const cred = await createUserWithEmailAndPassword(auth, recoveryEmail, cleanPin);
      saveStoredStaffLoginEmail(cleanName, recoveryEmail);
      try {
        await updateProfile(cred.user, { displayName: cleanName });
      } catch {
        // non-critical profile label update
      }
      return { user: cred.user, isRecovery: true };
    }

    if (mode === 'register') {
      const cred = await createUserWithEmailAndPassword(auth, defaultEmail, cleanPin);
      saveStoredStaffLoginEmail(cleanName, defaultEmail);
      try {
        await updateProfile(cred.user, { displayName: cleanName });
      } catch {
        // non-critical profile label update
      }
      return { user: cred.user, isRecovery: false };
    }

    try {
      const cred = await signInWithEmailAndPassword(auth, storedEmail, cleanPin);
      return { user: cred.user, isRecovery: false };
    } catch (primaryErr) {
      const primaryCode = (primaryErr as { code?: string })?.code || '';
      const isMissingOrWrong =
        primaryCode === 'auth/user-not-found' ||
        primaryCode === 'auth/wrong-password' ||
        primaryCode === 'auth/invalid-credential';

      if (!isMissingOrWrong) {
        throw primaryErr;
      }

      if (storedEmail !== defaultEmail) {
        try {
          const fallbackCred = await signInWithEmailAndPassword(auth, defaultEmail, cleanPin);
          saveStoredStaffLoginEmail(cleanName, defaultEmail);
          return { user: fallbackCred.user, isRecovery: false };
        } catch (fallbackErr) {
          const fallbackCode = (fallbackErr as { code?: string })?.code || '';
          const fallbackWrong =
            fallbackCode === 'auth/user-not-found' ||
            fallbackCode === 'auth/wrong-password' ||
            fallbackCode === 'auth/invalid-credential';
          if (!fallbackWrong) throw fallbackErr;
        }
      }

      if (mode === 'auto' && params.allowAutoRegister) {
        try {
          const regCred = await createUserWithEmailAndPassword(auth, defaultEmail, cleanPin);
          saveStoredStaffLoginEmail(cleanName, defaultEmail);
          try {
            await updateProfile(regCred.user, { displayName: cleanName });
          } catch {
            // non-critical
          }
          return { user: regCred.user, isRecovery: false };
        } catch (regErr) {
          const regCode = (regErr as { code?: string })?.code || '';
          if (regCode === 'auth/email-already-in-use') {
            throw new Error('WRONG_PIN_FOR_EXISTING_ACCOUNT');
          }
          throw regErr;
        }
      }

      throw primaryErr;
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'WRONG_PIN_FOR_EXISTING_ACCOUNT') {
      throw err;
    }
    throw mapFirebaseAuthError(err);
  }
}

function assertValidAsciiId(id: string, maxLen = 128): void {
  if (!id || id.length > maxLen || !/^[a-zA-Z0-9_-]+$/.test(id)) {
    throw new Error(`INVALID_ID: ${id}`);
  }
}

function assertValidDateId(dayId: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayId)) {
    throw new Error(`INVALID_DAY_ID: ${dayId}`);
  }
}

export async function completeGoogleRedirectSignIn(): Promise<User | null> {
  try {
    const res = await getRedirectResult(auth);
    return res?.user || null;
  } catch {
    return null;
  }
}

export async function signInWithGoogleForSync(): Promise<User | 'REDIRECT_STARTED'> {
  if (isNativeAndroidWebView()) {
    throw new Error('WEBVIEW_AUTH_UNSUPPORTED');
  }
  const inIframe = typeof window !== 'undefined' && window.self !== window.top;
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    return cred.user;
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/disallowed-useragent') {
      throw new Error('WEBVIEW_AUTH_UNSUPPORTED');
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error('UNAUTHORIZED_DOMAIN');
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('POPUP_CLOSED');
    }
    if (code === 'auth/network-request-failed') {
      throw new Error('NETWORK_ERROR');
    }
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      if (!inIframe && !isNativeAndroidWebView()) {
        await signInWithRedirect(auth, googleProvider);
        return 'REDIRECT_STARTED';
      }
      throw new Error('POPUP_BLOCKED');
    }
    throw err;
  }
}

export async function signOutCloudSync(): Promise<void> {
  await firebaseSignOut(auth);
}

/**
 * Writes strictly isolated private PII document /users/{uid}.
 */
export async function syncPrivateUserProfile(user: User, displayLabel: string): Promise<void> {
  assertValidAsciiId(user.uid, 128);
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const cleanName = (displayLabel || user.displayName || 'طاقم الإدارة').trim().slice(0, 80) || 'طاقم الإدارة';
  const email = (user.email || '').trim().slice(0, 256);

  try {
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        email,
        displayName: cleanName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        email,
        displayName: cleanName,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchSchoolWorkspace(
  schoolId = SCHOOL_WORKSPACE_ID
): Promise<CloudWorkspaceDoc | null> {
  assertValidAsciiId(schoolId, 64);
  const path = `schools/${schoolId}`;
  try {
    const snap = await getDoc(doc(db, 'schools', schoolId));
    if (!snap.exists()) return null;
    const data = snap.data() as CloudWorkspaceDoc;
    return data;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

let inFlightAdminBootstrap: {
  uid: string;
  promise: Promise<{ workspace: CloudWorkspaceDoc; secretKey: string; member: CloudMemberDoc }>;
} | null = null;

export async function ensureAdminAndWorkspace(params: {
  user: User;
  schoolTitle: string;
  displayLabel: string;
  preferredSecretKey?: string;
}): Promise<{ workspace: CloudWorkspaceDoc; secretKey: string; member: CloudMemberDoc }> {
  if (inFlightAdminBootstrap && inFlightAdminBootstrap.uid === params.user.uid) {
    return inFlightAdminBootstrap.promise;
  }
  const promise = ensureAdminAndWorkspaceImpl(params).finally(() => {
    if (inFlightAdminBootstrap?.promise === promise) {
      inFlightAdminBootstrap = null;
    }
  });
  inFlightAdminBootstrap = { uid: params.user.uid, promise };
  return promise;
}

async function ensureAdminAndWorkspaceImpl(params: {
  user: User;
  schoolTitle: string;
  displayLabel: string;
  preferredSecretKey?: string;
}): Promise<{ workspace: CloudWorkspaceDoc; secretKey: string; member: CloudMemberDoc }> {
  const { user, schoolTitle, displayLabel, preferredSecretKey } = params;
  assertValidAsciiId(user.uid, 128);
  const schoolId = SCHOOL_WORKSPACE_ID;
  const isPrimaryApkOwner = isPrimaryOwnerUser(user);

  if (user.emailVerified) {
    await syncPrivateUserProfile(user, displayLabel);

    // Ensure /admins/{uid} for email-verified owner
    const adminPath = `admins/${user.uid}`;
    const adminRef = doc(db, 'admins', user.uid);
    try {
      const adminSnap = await getDoc(adminRef);
      if (!adminSnap.exists()) {
        await setDoc(adminRef, {
          uid: user.uid,
          note: 'School Admin',
          createdAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, adminPath);
    }
  }

  let secretKey = normalizeSecretKeyInput(preferredSecretKey || loadStoredSecretKey());
  const existingWs = await fetchSchoolWorkspace(schoolId);
  if (!secretKey && !existingWs) {
    secretKey = generateSchoolSecretKey();
  }
  if (secretKey) {
    saveStoredSecretKey(secretKey);
  }

  const schoolPath = `schools/${schoolId}`;
  const schoolRef = doc(db, 'schools', schoolId);

  let workspace: CloudWorkspaceDoc;
  if (!existingWs) {
    const effectiveInitKey = secretKey || generateSchoolSecretKey();
    secretKey = effectiveInitKey;
    saveStoredSecretKey(effectiveInitKey);
    const keyFingerprint = await computeSecretKeyFingerprint(effectiveInitKey);
    const cleanTitle = schoolTitle.trim().slice(0, 160) || 'متوسطة أبو بكر علي بوعمامة 2 - وهران';
    try {
      await setDoc(schoolRef, {
        schoolId,
        ownerUid: user.uid,
        ...(isPrimaryApkOwner ? { apkAdminUid: user.uid } : {}),
        schoolTitle: cleanTitle,
        keyFingerprint,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      workspace = {
        schoolId,
        ownerUid: user.uid,
        ...(isPrimaryApkOwner ? { apkAdminUid: user.uid } : {}),
        schoolTitle: cleanTitle,
        keyFingerprint,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, schoolPath);
    }
  } else {
    workspace = existingWs;
    const desiredFp = secretKey ? await computeSecretKeyFingerprint(secretKey) : '';
    const needsApkBind = isPrimaryApkOwner && workspace.apkAdminUid !== user.uid;
    const needsKeyAlign = Boolean(preferredSecretKey && desiredFp && workspace.keyFingerprint !== desiredFp);
    if (needsApkBind || needsKeyAlign) {
      try {
        await updateDoc(schoolRef, {
          ...(needsApkBind ? { apkAdminUid: user.uid } : {}),
          ...(needsKeyAlign ? { keyFingerprint: desiredFp } : {}),
          updatedAt: serverTimestamp(),
        });
        workspace = {
          ...workspace,
          ...(needsApkBind ? { apkAdminUid: user.uid } : {}),
          ...(needsKeyAlign ? { keyFingerprint: desiredFp } : {}),
        };
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, schoolPath);
      }
    }
  }

  // Ensure Admin's own approved member record
  const memberPath = `schools/${schoolId}/members/${user.uid}`;
  const memberRef = doc(db, 'schools', schoolId, 'members', user.uid);
  const cleanLabel =
    displayLabel.trim().slice(0, 80) || (isPrimaryApkOwner ? 'ih31 (المالك)' : 'المدير');
  let member: CloudMemberDoc;
  try {
    const memSnap = await getDoc(memberRef);
    if (!memSnap.exists()) {
      member = {
        uid: user.uid,
        schoolId,
        schoolOwnerUid: workspace.ownerUid,
        ...(workspace.apkAdminUid ? { apkAdminUid: workspace.apkAdminUid } : {}),
        displayLabel: cleanLabel,
        role: 'admin',
        status: 'approved',
      };
      await setDoc(memberRef, {
        ...member,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingMem = memSnap.data() as CloudMemberDoc;
      if (
        existingMem.status !== 'approved' ||
        existingMem.role !== 'admin' ||
        (workspace.apkAdminUid && existingMem.apkAdminUid !== workspace.apkAdminUid)
      ) {
        await updateDoc(memberRef, {
          role: 'admin',
          status: 'approved',
          ...(workspace.apkAdminUid ? { apkAdminUid: workspace.apkAdminUid } : {}),
          displayLabel: cleanLabel,
          updatedAt: serverTimestamp(),
        });
      }
      member = {
        ...existingMem,
        role: 'admin',
        status: 'approved',
        ...(workspace.apkAdminUid ? { apkAdminUid: workspace.apkAdminUid } : {}),
        displayLabel: cleanLabel,
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, memberPath);
  }

  return { workspace, secretKey, member };
}

export async function rotateWorkspaceE2eeKey(params: {
  newSecretKey?: string;
  schoolTitle: string;
}): Promise<{ secretKey: string; keyFingerprint: string }> {
  const secretKey = normalizeSecretKeyInput(params.newSecretKey || generateSchoolSecretKey());
  const keyFingerprint = await computeSecretKeyFingerprint(secretKey);
  const schoolPath = `schools/${SCHOOL_WORKSPACE_ID}`;
  try {
    await updateDoc(doc(db, 'schools', SCHOOL_WORKSPACE_ID), {
      schoolTitle: params.schoolTitle.trim().slice(0, 160) || 'متوسطة أبو بكر علي بوعمامة 2 - وهران',
      keyFingerprint,
      updatedAt: serverTimestamp(),
    });
    saveStoredSecretKey(secretKey);
    return { secretKey, keyFingerprint };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, schoolPath);
  }
}

export async function requestCollectorMembership(params: {
  user: User;
  displayLabel: string;
  workspace: CloudWorkspaceDoc;
  pinCipher?: string;
  isRecovery?: boolean;
}): Promise<CloudMemberDoc> {
  const { user, displayLabel, workspace, pinCipher, isRecovery } = params;
  assertValidAsciiId(user.uid, 128);
  if (user.emailVerified) {
    await syncPrivateUserProfile(user, displayLabel);
  }

  const memberPath = `schools/${workspace.schoolId}/members/${user.uid}`;
  const memberRef = doc(db, 'schools', workspace.schoolId, 'members', user.uid);
  const cleanLabel = displayLabel.trim().slice(0, 80) || 'موظف غيابات';

  try {
    const snap = await getDoc(memberRef);
    if (snap.exists()) {
      const current = snap.data() as CloudMemberDoc;
      if (current.status !== 'revoked') {
        const needsLabelUpdate = !current.displayLabel || !current.displayLabel.trim();
        const needsPinUpdate = !!pinCipher && current.pinCipher !== pinCipher;
        if (needsLabelUpdate || needsPinUpdate) {
          await updateDoc(memberRef, {
            ...(needsLabelUpdate ? { displayLabel: cleanLabel } : {}),
            ...(needsPinUpdate ? { pinCipher } : {}),
            updatedAt: serverTimestamp(),
          });
          return {
            ...current,
            ...(needsLabelUpdate ? { displayLabel: cleanLabel } : {}),
            ...(needsPinUpdate ? { pinCipher } : {}),
          };
        }
      }
      return current;
    }

    const latestWs = (await fetchSchoolWorkspace(workspace.schoolId)) || workspace;
    const newMember: CloudMemberDoc = {
      uid: user.uid,
      schoolId: latestWs.schoolId,
      schoolOwnerUid: latestWs.ownerUid,
      ...(latestWs.apkAdminUid ? { apkAdminUid: latestWs.apkAdminUid } : {}),
      displayLabel: cleanLabel,
      role: 'collector',
      status: 'pending',
      ...(pinCipher ? { pinCipher } : {}),
      ...(isRecovery ? { recoveryRequest: true } : {}),
    };
    await setDoc(memberRef, {
      ...newMember,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return newMember;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, memberPath);
  }
}

export async function authorizeApkAdminMember(params: {
  schoolId: string;
  targetMemberUid: string;
  targetDisplayLabel: string;
  memberUidsToBackfill: string[];
}): Promise<void> {
  const { schoolId, targetMemberUid, targetDisplayLabel, memberUidsToBackfill } = params;
  assertValidAsciiId(schoolId, 64);
  assertValidAsciiId(targetMemberUid, 128);
  const schoolPath = `schools/${schoolId}`;
  const cleanLabel = targetDisplayLabel.trim().slice(0, 80) || 'المدير (تطبيق الهاتف)';

  try {
    await updateDoc(doc(db, 'schools', schoolId), {
      apkAdminUid: targetMemberUid,
      updatedAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'schools', schoolId, 'members', targetMemberUid), {
      status: 'approved',
      role: 'admin',
      displayLabel: cleanLabel,
      apkAdminUid: targetMemberUid,
      updatedAt: serverTimestamp(),
    });

    const others = memberUidsToBackfill.filter((uid) => uid && uid !== targetMemberUid);
    for (const uid of others) {
      await updateDoc(doc(db, 'schools', schoolId, 'members', uid), {
        apkAdminUid: targetMemberUid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, schoolPath);
  }
}

export async function syncApkAdminBackfillOnMembers(params: {
  schoolId: string;
  apkAdminUid: string;
  memberUids: string[];
}): Promise<void> {
  const { schoolId, apkAdminUid, memberUids } = params;
  assertValidAsciiId(schoolId, 64);
  assertValidAsciiId(apkAdminUid, 128);
  for (const uid of memberUids) {
    if (!uid) continue;
    try {
      await updateDoc(doc(db, 'schools', schoolId, 'members', uid), {
        apkAdminUid,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore individual stale/deleted member during background backfill
    }
  }
}

export async function updateMemberAccess(params: {
  schoolId: string;
  memberUid: string;
  status: 'approved' | 'revoked' | 'pending';
  role: CloudMemberRole;
  displayLabel: string;
  permissions?: MemberPermissions;
  assignedClasses?: string[];
  recoveryRequest?: boolean;
}): Promise<void> {
  const {
    schoolId,
    memberUid,
    status,
    role,
    displayLabel,
    permissions,
    assignedClasses,
    recoveryRequest,
  } = params;
  assertValidAsciiId(schoolId, 64);
  assertValidAsciiId(memberUid, 128);
  const path = `schools/${schoolId}/members/${memberUid}`;
  try {
    await updateDoc(doc(db, 'schools', schoolId, 'members', memberUid), {
      status,
      role,
      displayLabel: displayLabel.trim().slice(0, 80),
      ...(permissions ? { permissions } : {}),
      ...(assignedClasses !== undefined ? { assignedClasses: assignedClasses.slice(0, 40) } : {}),
      ...(recoveryRequest !== undefined ? { recoveryRequest } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeMemberAccess(schoolId: string, memberUid: string): Promise<void> {
  assertValidAsciiId(schoolId, 64);
  assertValidAsciiId(memberUid, 128);
  const path = `schools/${schoolId}/members/${memberUid}`;
  try {
    await deleteDoc(doc(db, 'schools', schoolId, 'members', memberUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeOwnMemberDoc(
  schoolId: string,
  uid: string,
  onMember: (member: CloudMemberDoc | null) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  const path = `schools/${schoolId}/members/${uid}`;
  return onSnapshot(
    doc(db, 'schools', schoolId, 'members', uid),
    (snap) => {
      onMember(snap.exists() ? (snap.data() as CloudMemberDoc) : null);
    },
    (error) => {
      if (isFirestoreTransientOfflineError(error)) return;
      console.warn('[firestore]', OperationType.GET, path, error);
      onError?.(error);
    }
  );
}

export function subscribeWorkspaceHeader(
  schoolId: string,
  onWorkspace: (ws: CloudWorkspaceDoc | null) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  const path = `schools/${schoolId}`;
  return onSnapshot(
    doc(db, 'schools', schoolId),
    (snap) => {
      onWorkspace(snap.exists() ? (snap.data() as CloudWorkspaceDoc) : null);
    },
    (error) => {
      if (isFirestoreTransientOfflineError(error)) return;
      console.warn('[firestore]', OperationType.GET, path, error);
      onError?.(error);
    }
  );
}

export type AdminListSubscriptionMode = 'boot' | 'owner' | 'apk_admin';

export function subscribeSchoolMembersForAdmin(
  schoolId: string,
  callerUid: string,
  mode: AdminListSubscriptionMode,
  onMembers: (members: CloudMemberDoc[]) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  const path = `schools/${schoolId}/members`;
  const baseCol = collection(db, 'schools', schoolId, 'members');
  // Pillar 8: queries mirror exact allow list predicates with zero get()/exists()
  const q =
    mode === 'boot'
      ? query(baseCol)
      : mode === 'owner'
        ? query(baseCol, where('schoolOwnerUid', '==', callerUid))
        : query(baseCol, where('apkAdminUid', '==', callerUid));

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as CloudMemberDoc);
      list.sort((a, b) => {
        const order = { pending: 0, approved: 1, revoked: 2 };
        if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
        return a.displayLabel.localeCompare(b.displayLabel, 'ar');
      });
      onMembers(list);
    },
    (error) => {
      if (isFirestoreTransientOfflineError(error)) return;
      console.warn('[firestore]', OperationType.LIST, path, error);
      onError?.(error);
    }
  );
}

// =========================================================================
// Option A: Structured Class-Isolated & Per-Period Firestore Sync + Audit Log
// =========================================================================

function fnv1a64Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < bytes.length; i += 1) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= bytes[bytes.length - 1 - i] ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export function encodeAsciiDocId(prefix: string, rawValue: string): string {
  const bytes = new TextEncoder().encode(rawValue);
  if (bytes.length <= 28) {
    let hex = '';
    for (let i = 0; i < bytes.length; i += 1) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    return `${prefix}${hex || '0'}`;
  }
  return `${prefix}h_${fnv1a64Hex(rawValue)}_${bytes.length}`;
}

export function encodePeriodAbsenceDocId(studentId: string, periodIndex: number): string {
  const suffix = periodIndex >= 0 && periodIndex <= 7 ? `p${periodIndex}` : 'day';
  const base = encodeAsciiDocId('abs_', studentId);
  return `${base}_${suffix}`.slice(0, 120);
}

export function encodePeriodCheckDocId(classId: string, periodIndex: number): string {
  return `${encodeAsciiDocId('chk_', classId)}_p${Math.max(0, Math.min(7, periodIndex))}`.slice(
    0,
    120
  );
}

export function encodeDismissedDocId(studentId: string): string {
  return encodeAsciiDocId('dis_', studentId).slice(0, 120);
}

export interface PublicStaffDirectoryEntry {
  id: string;
  label: string;
  roleHint: 'teacher' | 'supervisor' | 'staff';
  subtitle: string;
}

export interface PublicStaffDirectoryDoc {
  dirId: 'staff';
  schoolId: string;
  names: PublicStaffDirectoryEntry[];
}

export async function fetchPublicStaffDirectory(
  schoolId = SCHOOL_WORKSPACE_ID
): Promise<PublicStaffDirectoryEntry[]> {
  assertValidAsciiId(schoolId, 64);
  try {
    const snap = await getDoc(doc(db, 'schools', schoolId, 'publicDirectory', 'staff'));
    if (!snap.exists()) return [];
    const data = snap.data() as Partial<PublicStaffDirectoryDoc>;
    if (!Array.isArray(data.names)) return [];
    return data.names
      .filter(
        (item): item is PublicStaffDirectoryEntry =>
          !!item && typeof item.label === 'string' && item.label.trim().length > 0
      )
      .slice(0, 300);
  } catch {
    return [];
  }
}

export async function pushPublicStaffDirectory(params: {
  schoolId: string;
  entries: PublicStaffDirectoryEntry[];
}): Promise<void> {
  const { schoolId, entries } = params;
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  assertValidAsciiId(schoolId, 64);
  const path = `schools/${schoolId}/publicDirectory/staff`;
  const ref = doc(db, 'schools', schoolId, 'publicDirectory', 'staff');
  const cleanNames = entries.slice(0, 300).map((e) => ({
    id: String(e.id || '').slice(0, 64) || 'staff',
    label: String(e.label || '').trim().slice(0, 80),
    roleHint: (e.roleHint === 'teacher' || e.roleHint === 'supervisor'
      ? e.roleHint
      : 'staff') as 'teacher' | 'supervisor' | 'staff',
    subtitle: String(e.subtitle || '').trim().slice(0, 80),
  }));

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        dirId: 'staff',
        schoolId,
        names: cleanNames,
        updatedByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        names: cleanNames,
        updatedByUid: uid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function computeAssignedClassesForMember(
  displayLabel: string,
  state: Pick<
    AppState,
    | 'classes'
    | 'customTeachers'
    | 'supervisors'
    | 'customAssignments'
    | 'customClassSchedules'
    | 'teacherSubstitutions'
  >
): string[] {
  const matched = matchOfficialStaffMember(displayLabel, state);
  if (!matched || matched.kind !== 'teacher' || !matched.teacher) {
    return [];
  }
  const tid = matched.teacher.id;
  const assignments = resolveAssignments(state);
  const schedules = resolveClassSchedules(state);
  const classesList = state.classes || [];
  const classSet = new Set<string>();
  const todayISO = getTodayISO();
  const activeSubs = getActiveSubstitutionsForDate(todayISO, state).filter(
    (s) => s.substituteTeacherId === tid
  );
  const coveredTeacherIds = new Set(activeSubs.map((s) => s.absentTeacherId));

  for (const classId of classesList) {
    const matrix = schedules[classId];
    if (!matrix) continue;
    for (let d = 0; d < 5; d += 1) {
      const daySlots = matrix[d];
      if (!daySlots) continue;
      for (let p = 0; p < 8; p += 1) {
        const slot = daySlots[p];
        if (!slot) continue;
        const primaryId = getSlotTeacherId(classId, slot, assignments);
        const secondaryId = getSlotSecondaryTeacherId(classId, slot, assignments);
        if (primaryId === tid || secondaryId === tid) {
          classSet.add(classId);
        } else if (
          (primaryId && coveredTeacherIds.has(primaryId)) ||
          (secondaryId && coveredTeacherIds.has(secondaryId))
        ) {
          const matchingSub = activeSubs.find(
            (s) =>
              (s.absentTeacherId === primaryId || s.absentTeacherId === secondaryId) &&
              (!s.periodIndices || s.periodIndices.length === 0 || s.periodIndices.includes(p))
          );
          if (matchingSub) classSet.add(classId);
        }
      }
    }
  }

  for (const [k, v] of Object.entries(assignments)) {
    if (v === tid || coveredTeacherIds.has(v)) {
      const cls = k.split('::')[0];
      if (cls) classSet.add(cls);
    }
  }

  return Array.from(classSet).slice(0, 40);
}

export async function syncAllMembersAssignedClasses(params: {
  schoolId: string;
  members: CloudMemberDoc[];
  state: Pick<
    AppState,
    | 'classes'
    | 'customTeachers'
    | 'supervisors'
    | 'customAssignments'
    | 'customClassSchedules'
    | 'teacherSubstitutions'
  >;
}): Promise<void> {
  const { schoolId, members, state } = params;
  assertValidAsciiId(schoolId, 64);
  for (const member of members) {
    if (member.status !== 'approved' || member.role !== 'collector') continue;
    const desired = computeAssignedClassesForMember(member.displayLabel, state);
    const current = member.assignedClasses || [];
    const same =
      desired.length === current.length && desired.every((cls, idx) => current[idx] === cls);
    if (same) continue;
    try {
      await updateDoc(doc(db, 'schools', schoolId, 'members', member.uid), {
        assignedClasses: desired,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal per member update
    }
  }
}

export interface AppConfigScheduleDoc {
  configId: 'schedule';
  schoolId: string;
  schoolName: string;
  directorateName: string;
  classes: string[];
  supervisors: Supervisor[];
  customTeachers: Teacher[];
  customAssignments: Record<string, string>;
  // Stored as serialized map per class->dayIndex->periodIndex so Firestore never hits nested-array restrictions
  scheduleSlots: Record<string, Record<string, ScheduleSlot>>;
  customRooms: string[];
  archivedClasses?: Record<string, ArchivedClassInfo>;
  archivedRooms?: Record<string, ArchivedRoomInfo>;
  teacherSubstitutions?: TeacherSubstitution[];
  updatedByUid: string;
  updatedAtMs: number;
}

export interface AppConfigNoticesDoc {
  configId: 'notices';
  schoolId: string;
  archivedStudents: Record<string, ArchivedStudentInfo>;
  issuedNotices: Record<string, Partial<Record<NoticeStage, string>>>;
  updatedByUid: string;
  updatedAtMs: number;
}

function encodeScheduleMatrixToMap(
  schedules?: Record<string, (ScheduleSlot | null)[][]>
): Record<string, Record<string, ScheduleSlot>> {
  const out: Record<string, Record<string, ScheduleSlot>> = {};
  if (!schedules) return out;
  for (const [classId, matrix] of Object.entries(schedules)) {
    const classSlots: Record<string, ScheduleSlot> = {};
    for (let d = 0; d < 5; d += 1) {
      for (let p = 0; p < 8; p += 1) {
        const slot = matrix?.[d]?.[p];
        if (!slot) continue;
        classSlots[`${d}_${p}`] = {
          subject: slot.subject,
          room: slot.room,
          kind: slot.kind,
          ...(slot.secondarySubject ? { secondarySubject: slot.secondarySubject } : {}),
          ...(slot.secondaryRoom ? { secondaryRoom: slot.secondaryRoom } : {}),
          ...(slot.teacherOverrideId ? { teacherOverrideId: slot.teacherOverrideId } : {}),
          ...(slot.secondaryTeacherId ? { secondaryTeacherId: slot.secondaryTeacherId } : {}),
        };
      }
    }
    if (Object.keys(classSlots).length > 0) {
      out[classId] = classSlots;
    }
  }
  return out;
}

export function decodeScheduleMapToMatrix(
  scheduleSlots?: Record<string, Record<string, ScheduleSlot>>
): Record<string, (ScheduleSlot | null)[][]> | undefined {
  if (!scheduleSlots || Object.keys(scheduleSlots).length === 0) return undefined;
  const out: Record<string, (ScheduleSlot | null)[][]> = {};
  for (const [classId, slotMap] of Object.entries(scheduleSlots)) {
    const matrix: (ScheduleSlot | null)[][] = Array.from({ length: 5 }, () =>
      Array.from({ length: 8 }, () => null)
    );
    for (const [dpKey, slot] of Object.entries(slotMap || {})) {
      const [dStr, pStr] = dpKey.split('_');
      const d = Number(dStr);
      const p = Number(pStr);
      if (d >= 0 && d < 5 && p >= 0 && p < 8 && slot) {
        matrix[d][p] = slot;
      }
    }
    out[classId] = matrix;
  }
  return out;
}

export async function pushAppConfigSchedule(params: {
  schoolId: string;
  state: AppState;
}): Promise<void> {
  const { schoolId, state } = params;
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  assertValidAsciiId(schoolId, 64);
  const path = `schools/${schoolId}/appConfig/schedule`;
  const ref = doc(db, 'schools', schoolId, 'appConfig', 'schedule');
  const scheduleSlots = encodeScheduleMatrixToMap(state.customClassSchedules);
  const teachers = resolveTeachers(state, true);
  const hasArchivedClasses =
    state.archivedClasses && Object.keys(state.archivedClasses).length > 0;
  const hasArchivedRooms =
    state.archivedRooms && Object.keys(state.archivedRooms).length > 0;
  const hasSubstitutions =
    Array.isArray(state.teacherSubstitutions) && state.teacherSubstitutions.length > 0;

  const payload = {
    configId: 'schedule',
    schoolId,
    schoolName: (state.schoolName || '').slice(0, 160),
    directorateName: (state.directorateName || '').slice(0, 160),
    classes: (state.classes || []).slice(0, 60),
    supervisors: (state.supervisors || []).slice(0, 80),
    customTeachers: teachers.slice(0, 160),
    customAssignments: state.customAssignments || {},
    scheduleSlots,
    customRooms: (state.customRooms || []).slice(0, 80),
    ...(hasArchivedClasses ? { archivedClasses: state.archivedClasses } : {}),
    ...(hasArchivedRooms ? { archivedRooms: state.archivedRooms } : {}),
    ...(hasSubstitutions
      ? { teacherSubstitutions: state.teacherSubstitutions!.slice(0, 200) }
      : {}),
    updatedByUid: uid,
    updatedAtMs: Date.now(),
  };

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (
      (code === 'permission-denied' || String(error).includes('permission')) &&
      (hasArchivedClasses || hasArchivedRooms || hasSubstitutions)
    ) {
      // Preview mode before updated firestore.rules deployment: fallback gracefully without crashing UI
      console.warn(
        '[cloudSync] New schedule fields await updated firestore.rules deployment; saved locally.',
        path
      );
      return;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pushAppConfigNotices(params: {
  schoolId: string;
  state: AppState;
}): Promise<void> {
  const { schoolId, state } = params;
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  assertValidAsciiId(schoolId, 64);
  const path = `schools/${schoolId}/appConfig/notices`;
  const ref = doc(db, 'schools', schoolId, 'appConfig', 'notices');

  const payload = {
    configId: 'notices',
    schoolId,
    archivedStudents: state.archivedStudents || {},
    issuedNotices: state.issuedNotices || {},
    updatedByUid: uid,
    updatedAtMs: Date.now(),
  };

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeOptionAAppConfig(params: {
  schoolId: string;
  includeNotices: boolean;
  onSchedule: (docData: AppConfigScheduleDoc, isRemoteWrite: boolean) => void;
  onNotices?: (docData: AppConfigNoticesDoc, isRemoteWrite: boolean) => void;
  onError?: (error: unknown) => void;
}): Unsubscribe {
  const { schoolId, includeNotices, onSchedule, onNotices, onError } = params;
  const currentUid = auth.currentUser?.uid || '';
  const unsubs: Unsubscribe[] = [];

  const schedPath = `schools/${schoolId}/appConfig/schedule`;
  unsubs.push(
    onSnapshot(
      doc(db, 'schools', schoolId, 'appConfig', 'schedule'),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as AppConfigScheduleDoc;
        const isRemote = !!data.updatedByUid && data.updatedByUid !== currentUid;
        if (snap.metadata.hasPendingWrites && !isRemote) return;
        onSchedule(data, isRemote);
      },
      (error) => {
        if (isFirestoreTransientOfflineError(error)) return;
        console.warn('[firestore]', OperationType.GET, schedPath, error);
        onError?.(error);
      }
    )
  );

  if (includeNotices && onNotices) {
    const noticesPath = `schools/${schoolId}/appConfig/notices`;
    unsubs.push(
      onSnapshot(
        doc(db, 'schools', schoolId, 'appConfig', 'notices'),
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data() as AppConfigNoticesDoc;
          const isRemote = !!data.updatedByUid && data.updatedByUid !== currentUid;
          if (snap.metadata.hasPendingWrites && !isRemote) return;
          onNotices(data, isRemote);
        },
        (error) => {
          if (isFirestoreTransientOfflineError(error)) return;
          console.warn('[firestore]', OperationType.GET, noticesPath, error);
          onError?.(error);
        }
      )
    );
  }

  return () => {
    for (const u of unsubs) u();
  };
}

export interface ClassRosterDoc {
  classDocId: string;
  classId: string;
  schoolId: string;
  schoolOwnerUid: string;
  apkAdminUid?: string;
  students: Student[];
  updatedByUid: string;
  updatedAtMs: number;
}

export async function pushClassRoster(params: {
  schoolId: string;
  classId: string;
  students: Student[];
  workspace: CloudWorkspaceDoc;
}): Promise<void> {
  const { schoolId, classId, students, workspace } = params;
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  assertValidAsciiId(schoolId, 64);
  const classDocId = encodeAsciiDocId('cls_', classId);
  assertValidAsciiId(classDocId, 128);
  const path = `schools/${schoolId}/classRosters/${classDocId}`;
  const ref = doc(db, 'schools', schoolId, 'classRosters', classDocId);
  const cleanStudents = students
    .filter((s) => s.classId === classId)
    .slice(0, 80)
    .map((s) => ({
      id: String(s.id).slice(0, 128),
      name: String(s.name).trim().slice(0, 100),
      classId: String(s.classId).slice(0, 32),
      residence: s.residence === 'ن' ? ('ن' as const) : ('خ' as const),
    }));

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        classDocId,
        classId: classId.slice(0, 32),
        schoolId,
        schoolOwnerUid: workspace.ownerUid,
        ...(workspace.apkAdminUid ? { apkAdminUid: workspace.apkAdminUid } : {}),
        students: cleanStudents,
        updatedByUid: uid,
        updatedAtMs: Date.now(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        students: cleanStudents,
        updatedByUid: uid,
        updatedAtMs: Date.now(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pushAllClassRosters(params: {
  schoolId: string;
  state: AppState;
  workspace: CloudWorkspaceDoc;
}): Promise<void> {
  const { schoolId, state, workspace } = params;
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const grouped = new Map<string, Student[]>();
  for (const cls of state.classes || []) {
    grouped.set(cls, []);
  }
  for (const st of state.students || []) {
    const arr = grouped.get(st.classId) || [];
    arr.push(st);
    grouped.set(st.classId, arr);
  }

  for (const [classId, students] of grouped.entries()) {
    await pushClassRoster({ schoolId, classId, students, workspace });
  }
}

export function subscribeOptionAClassRosters(params: {
  schoolId: string;
  classIds: string[];
  onRosterUpdate: (classId: string, students: Student[]) => void;
  onError?: (error: unknown) => void;
}): Unsubscribe {
  const { schoolId, classIds, onRosterUpdate, onError } = params;
  const uniqueClasses = Array.from(new Set(classIds.filter(Boolean))).slice(0, 60);
  const unsubs: Unsubscribe[] = [];

  for (const classId of uniqueClasses) {
    const classDocId = encodeAsciiDocId('cls_', classId);
    const path = `schools/${schoolId}/classRosters/${classDocId}`;
    unsubs.push(
      onSnapshot(
        doc(db, 'schools', schoolId, 'classRosters', classDocId),
        (snap) => {
          if (!snap.exists()) return;
          const data = snap.data() as Partial<ClassRosterDoc>;
          if (!Array.isArray(data.students)) return;
          onRosterUpdate(data.classId || classId, data.students);
        },
        (error) => {
          if (isFirestoreTransientOfflineError(error)) return;
          console.warn('[firestore]', OperationType.GET, path, error);
          onError?.(error);
        }
      )
    );
  }

  return () => {
    for (const u of unsubs) u();
  };
}

export interface PeriodAbsenceDoc {
  absenceDocId: string;
  schoolId: string;
  dayId: string;
  studentId: string;
  classId: string;
  periodIndex: number; // 0..7 or -1 for full/day-level entry without specific period
  shift: 'morning' | 'afternoon' | 'full';
  hours: number;
  justified: boolean;
  note: string;
  carriedFromDate?: string;
  recordedByUid: string;
  recordedByName: string;
  recordedAtMs: number;
  justifiedByUid?: string;
  justifiedBy?: string;
  justifiedAtMs?: number;
  updatedByUid: string;
  updatedByName: string;
}

export async function recordAuditLogOptionA(params: {
  schoolId: string;
  dayId: string;
  studentId: string;
  studentName: string;
  classId: string;
  periodIndex?: number;
  action: AuditLogAction;
  actorName: string;
  details?: string;
}): Promise<AuditLogEntry | null> {
  const {
    schoolId,
    dayId,
    studentId,
    studentName,
    classId,
    periodIndex,
    action,
    actorName,
    details,
  } = params;
  const uid = auth.currentUser?.uid;
  const timestampMs = Date.now();
  const logId = `log_${timestampMs.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  const entry: AuditLogEntry = {
    id: logId,
    schoolId,
    dayId,
    studentId,
    studentName,
    classId,
    ...(periodIndex !== undefined ? { periodIndex } : {}),
    action,
    actorUid: uid || 'local',
    actorName: actorName.trim().slice(0, 80) || 'عضو الطاقم',
    timestampMs,
    ...(details ? { details: details.slice(0, 200) } : {}),
  };

  if (!uid) return entry;
  assertValidAsciiId(schoolId, 64);
  assertValidDateId(dayId);

  const path = `schools/${schoolId}/days/${dayId}/auditLogs/${logId}`;
  try {
    await setDoc(doc(db, 'schools', schoolId, 'days', dayId, 'auditLogs', logId), {
      logId,
      schoolId,
      dayId,
      studentId: String(studentId).slice(0, 128),
      studentName: String(studentName).trim().slice(0, 100) || 'تلميذ',
      classId: String(classId).slice(0, 32),
      ...(periodIndex !== undefined ? { periodIndex } : {}),
      action,
      actorUid: uid,
      actorName: entry.actorName,
      timestampMs,
      ...(entry.details ? { details: entry.details } : {}),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (
      isFirestoreTransientOfflineError(error) ||
      code === 'permission-denied' ||
      String(error).includes('permission')
    ) {
      // Keep local audit log intact without crashing UI before updated firestore.rules deployment
      console.warn('[auditLog] Cloud sync deferred (permissions/offline):', action);
    } else {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }
  return entry;
}

async function getDocSafeForWrite(
  ref: DocumentReference<DocumentData>
): Promise<DocumentSnapshot<DocumentData> | null> {
  try {
    return await getDoc(ref);
  } catch (error) {
    if (isFirestoreTransientOfflineError(error)) {
      try {
        return await getDocFromCache(ref);
      } catch {
        return null;
      }
    }
    throw error;
  }
}

export async function syncStudentPeriodAbsenceOptionA(params: {
  schoolId: string;
  dayId: string;
  student: Student;
  periodIndex: number; // 0..7 or -1
  isAbsentInPeriod: boolean;
  entry?: StudentAbsenceEntry;
  actorName: string;
  isAdminOrFullStaff: boolean;
}): Promise<void> {
  const {
    schoolId,
    dayId,
    student,
    periodIndex,
    isAbsentInPeriod,
    entry,
    actorName,
    isAdminOrFullStaff,
  } = params;
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  assertValidAsciiId(schoolId, 64);
  assertValidDateId(dayId);

  const absenceDocId = encodePeriodAbsenceDocId(student.id, periodIndex);
  const path = `schools/${schoolId}/days/${dayId}/absences/${absenceDocId}`;
  const ref = doc(db, 'schools', schoolId, 'days', dayId, 'absences', absenceDocId);
  const nowMs = Date.now();
  const cleanActor = actorName.trim().slice(0, 80) || 'عضو الطاقم';

  try {
    const snap = await getDocSafeForWrite(ref);
    if (!isAbsentInPeriod || !entry) {
      if (!snap || !snap.exists()) return;
      const existingData = snap.data() as PeriodAbsenceDoc;
      if (isAdminOrFullStaff || existingData.recordedByUid === uid) {
        await deleteDoc(ref);
      } else {
        throw new Error('CREATOR_ONLY_UNDO');
      }
      return;
    }

    if (!snap || !snap.exists()) {
      await setDoc(ref, {
        absenceDocId,
        schoolId,
        dayId,
        studentId: student.id.slice(0, 128),
        classId: student.classId.slice(0, 32),
        periodIndex,
        shift: entry.shift,
        hours: Math.max(1, Math.min(8, Math.round(entry.hours || 1))),
        justified: !!entry.justified,
        note: (entry.note || '').slice(0, 200),
        ...(entry.carriedFromDate ? { carriedFromDate: entry.carriedFromDate } : {}),
        recordedByUid: uid,
        recordedByName: (entry.recordedByName || '').trim().slice(0, 80) || cleanActor,
        recordedAtMs: entry.recordedAtMs || nowMs,
        ...(entry.justified
          ? {
              justifiedByUid: entry.justifiedByUid || uid,
              justifiedBy: (entry.justifiedBy || '').trim().slice(0, 80) || cleanActor,
              justifiedAtMs: entry.justifiedAtMs || nowMs,
            }
          : {}),
        updatedByUid: uid,
        updatedByName: cleanActor,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existingData = snap.data() as PeriodAbsenceDoc;
      const isCreator = existingData.recordedByUid === uid;
      if (isAdminOrFullStaff || isCreator) {
        await updateDoc(ref, {
          shift: entry.shift,
          hours: Math.max(1, Math.min(8, Math.round(entry.hours || 1))),
          justified: !!entry.justified,
          note: (entry.note || '').slice(0, 200),
          carriedFromDate: entry.carriedFromDate ? entry.carriedFromDate : deleteField(),
          justifiedByUid: entry.justified ? entry.justifiedByUid || uid : deleteField(),
          justifiedBy: entry.justified
            ? (entry.justifiedBy || '').trim().slice(0, 80) || cleanActor
            : deleteField(),
          justifiedAtMs: entry.justified ? entry.justifiedAtMs || nowMs : deleteField(),
          updatedByUid: uid,
          updatedByName: cleanActor,
          updatedAt: serverTimestamp(),
        });
      } else {
        // Non-creator colleague: only allowed to update justification fields per Firestore rules
        await updateDoc(ref, {
          justified: !!entry.justified,
          justifiedByUid: entry.justified ? entry.justifiedByUid || uid : deleteField(),
          justifiedBy: entry.justified
            ? (entry.justifiedBy || '').trim().slice(0, 80) || cleanActor
            : deleteField(),
          justifiedAtMs: entry.justified ? entry.justifiedAtMs || nowMs : deleteField(),
          updatedByUid: uid,
          updatedByName: cleanActor,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    if (error instanceof Error && error.message === 'CREATOR_ONLY_UNDO') {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncStudentAllPeriodsOptionA(params: {
  schoolId: string;
  dayId: string;
  student: Student;
  entry: StudentAbsenceEntry | undefined;
  actorName: string;
  isAdminOrFullStaff: boolean;
}): Promise<void> {
  const { schoolId, dayId, student, entry, actorName, isAdminOrFullStaff } = params;
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  assertValidAsciiId(schoolId, 64);
  assertValidDateId(dayId);

  const periods =
    entry && entry.periods && entry.periods.length === 8
      ? entry.periods
      : Array(8).fill(false);
  const colRef = collection(db, 'schools', schoolId, 'days', dayId, 'absences');
  const path = `schools/${schoolId}/days/${dayId}/absences`;
  const nowMs = Date.now();
  const cleanActor = actorName.trim().slice(0, 80) || 'عضو الطاقم';

  try {
    // Fetch existing period docs for this student in 1 query (satisfies classId rule isolation)
    const existingByDocId = new Map<string, PeriodAbsenceDoc>();
    let queriedOk = false;
    try {
      const qSnap = await getDocs(
        query(
          colRef,
          where('classId', '==', student.classId.slice(0, 32)),
          where('studentId', '==', student.id.slice(0, 128))
        )
      );
      for (const d of qSnap.docs) {
        existingByDocId.set(d.id, d.data() as PeriodAbsenceDoc);
      }
      queriedOk = true;
    } catch {
      queriedOk = false;
    }

    if (!queriedOk) {
      const tasks: Promise<void>[] = [];
      for (let p = 0; p < 8; p += 1) {
        const active = !!entry && periods[p];
        tasks.push(
          syncStudentPeriodAbsenceOptionA({
            schoolId,
            dayId,
            student,
            periodIndex: p,
            isAbsentInPeriod: active,
            entry,
            actorName,
            isAdminOrFullStaff,
          })
        );
      }
      await Promise.all(tasks);
      return;
    }

    const batch = writeBatch(db);
    let ops = 0;
    let skippedColleagueDelete = false;

    for (let p = 0; p < 8; p += 1) {
      const absenceDocId = encodePeriodAbsenceDocId(student.id, p);
      const ref = doc(db, 'schools', schoolId, 'days', dayId, 'absences', absenceDocId);
      const existingData = existingByDocId.get(absenceDocId);
      const active = !!entry && periods[p];

      if (!active || !entry) {
        if (existingData) {
          if (isAdminOrFullStaff || existingData.recordedByUid === uid) {
            batch.delete(ref);
            ops += 1;
          } else {
            skippedColleagueDelete = true;
          }
        }
        continue;
      }

      if (!existingData) {
        batch.set(ref, {
          absenceDocId,
          schoolId,
          dayId,
          studentId: student.id.slice(0, 128),
          classId: student.classId.slice(0, 32),
          periodIndex: p,
          shift: entry.shift,
          hours: Math.max(1, Math.min(8, Math.round(entry.hours || 1))),
          justified: !!entry.justified,
          note: (entry.note || '').slice(0, 200),
          ...(entry.carriedFromDate ? { carriedFromDate: entry.carriedFromDate } : {}),
          recordedByUid: uid,
          recordedByName: (entry.recordedByName || '').trim().slice(0, 80) || cleanActor,
          recordedAtMs: entry.recordedAtMs || nowMs,
          ...(entry.justified
            ? {
                justifiedByUid: entry.justifiedByUid || uid,
                justifiedBy: (entry.justifiedBy || '').trim().slice(0, 80) || cleanActor,
                justifiedAtMs: entry.justifiedAtMs || nowMs,
              }
            : {}),
          updatedByUid: uid,
          updatedByName: cleanActor,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        ops += 1;
      } else {
        const isCreator = existingData.recordedByUid === uid;
        if (isAdminOrFullStaff || isCreator) {
          batch.update(ref, {
            shift: entry.shift,
            hours: Math.max(1, Math.min(8, Math.round(entry.hours || 1))),
            justified: !!entry.justified,
            note: (entry.note || '').slice(0, 200),
            carriedFromDate: entry.carriedFromDate ? entry.carriedFromDate : deleteField(),
            justifiedByUid: entry.justified ? entry.justifiedByUid || uid : deleteField(),
            justifiedBy: entry.justified
              ? (entry.justifiedBy || '').trim().slice(0, 80) || cleanActor
              : deleteField(),
            justifiedAtMs: entry.justified ? entry.justifiedAtMs || nowMs : deleteField(),
            updatedByUid: uid,
            updatedByName: cleanActor,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.update(ref, {
            justified: !!entry.justified,
            justifiedByUid: entry.justified ? entry.justifiedByUid || uid : deleteField(),
            justifiedBy: entry.justified
              ? (entry.justifiedBy || '').trim().slice(0, 80) || cleanActor
              : deleteField(),
            justifiedAtMs: entry.justified ? entry.justifiedAtMs || nowMs : deleteField(),
            updatedByUid: uid,
            updatedByName: cleanActor,
            updatedAt: serverTimestamp(),
          });
        }
        ops += 1;
      }
    }

    // Clean up any stray day-level (-1) entry when clearing completely
    if (!entry) {
      const dayDocId = encodePeriodAbsenceDocId(student.id, -1);
      const dayExisting = existingByDocId.get(dayDocId);
      if (dayExisting) {
        if (isAdminOrFullStaff || dayExisting.recordedByUid === uid) {
          batch.delete(doc(db, 'schools', schoolId, 'days', dayId, 'absences', dayDocId));
          ops += 1;
        } else {
          skippedColleagueDelete = true;
        }
      }
    }

    if (ops > 0) {
      await batch.commit();
    } else if (skippedColleagueDelete) {
      throw new Error('CREATOR_ONLY_UNDO');
    }
  } catch (error) {
    if (error instanceof Error && error.message === 'CREATOR_ONLY_UNDO') {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function justifyStudentAbsencesOptionA(params: {
  schoolId: string;
  dayId: string;
  studentId: string;
  classId: string;
  justified: boolean;
  actorName: string;
}): Promise<void> {
  const { schoolId, dayId, studentId, classId, justified, actorName } = params;
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  assertValidAsciiId(schoolId, 64);
  assertValidDateId(dayId);
  const nowMs = Date.now();
  const cleanActor = actorName.trim().slice(0, 80) || 'عضو الطاقم';
  const colRef = collection(db, 'schools', schoolId, 'days', dayId, 'absences');

  try {
    const qSnap = await getDocs(
      query(
        colRef,
        where('classId', '==', classId.slice(0, 32)),
        where('studentId', '==', studentId.slice(0, 128))
      )
    );
    if (!qSnap.empty) {
      const batch = writeBatch(db);
      for (const d of qSnap.docs) {
        batch.update(d.ref, {
          justified,
          justifiedByUid: justified ? uid : deleteField(),
          justifiedBy: justified ? cleanActor : deleteField(),
          justifiedAtMs: justified ? nowMs : deleteField(),
          updatedByUid: uid,
          updatedByName: cleanActor,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return;
    }
  } catch {
    // Fall back to direct doc refs below
  }

  for (const p of [-1, 0, 1, 2, 3, 4, 5, 6, 7]) {
    const absenceDocId = encodePeriodAbsenceDocId(studentId, p);
    const ref = doc(db, 'schools', schoolId, 'days', dayId, 'absences', absenceDocId);
    try {
      const snap = await getDocSafeForWrite(ref);
      if (!snap || !snap.exists()) continue;
      await updateDoc(ref, {
        justified,
        justifiedByUid: justified ? uid : deleteField(),
        justifiedBy: justified ? cleanActor : deleteField(),
        justifiedAtMs: justified ? nowMs : deleteField(),
        updatedByUid: uid,
        updatedByName: cleanActor,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Ignore individual missing/restricted doc
    }
  }
}

export async function clearClassAbsencesOptionA(params: {
  schoolId: string;
  dayId: string;
  classId: string;
  studentIds: string[];
  isAdminOrFullStaff: boolean;
}): Promise<void> {
  const { schoolId, dayId, classId, studentIds, isAdminOrFullStaff } = params;
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  assertValidAsciiId(schoolId, 64);
  assertValidDateId(dayId);
  const colRef = collection(db, 'schools', schoolId, 'days', dayId, 'absences');

  try {
    const qSnap = await getDocs(query(colRef, where('classId', '==', classId.slice(0, 32))));
    if (!qSnap.empty) {
      const batch = writeBatch(db);
      let ops = 0;
      for (const d of qSnap.docs) {
        const data = d.data() as PeriodAbsenceDoc;
        if (isAdminOrFullStaff || data.recordedByUid === uid) {
          batch.delete(d.ref);
          ops += 1;
        }
      }
      if (ops > 0) {
        await batch.commit();
      }
      return;
    }
  } catch {
    // Fallback to per-doc delete
  }

  const batch = writeBatch(db);
  let ops = 0;

  for (const stuId of studentIds) {
    for (const p of [-1, 0, 1, 2, 3, 4, 5, 6, 7]) {
      const absenceDocId = encodePeriodAbsenceDocId(stuId, p);
      const ref = doc(db, 'schools', schoolId, 'days', dayId, 'absences', absenceDocId);
      try {
        const snap = await getDocSafeForWrite(ref);
        if (!snap || !snap.exists()) continue;
        const data = snap.data() as PeriodAbsenceDoc;
        if (isAdminOrFullStaff || data.recordedByUid === uid) {
          batch.delete(ref);
          ops += 1;
        }
      } catch {
        // skip
      }
    }
  }
  if (ops > 0) {
    await batch.commit();
  }
}

export function buildStudentAbsencesFromPeriodDocs(
  docs: PeriodAbsenceDoc[]
): Record<string, StudentAbsenceEntry> {
  const grouped = new Map<string, PeriodAbsenceDoc[]>();
  for (const d of docs) {
    const arr = grouped.get(d.studentId) || [];
    arr.push(d);
    grouped.set(d.studentId, arr);
  }

  const out: Record<string, StudentAbsenceEntry> = {};
  for (const [studentId, list] of grouped.entries()) {
    if (list.length === 0) continue;
    const periods = Array(8).fill(false) as boolean[];
    let hasSpecificPeriod = false;
    for (const item of list) {
      if (item.periodIndex >= 0 && item.periodIndex <= 7) {
        periods[item.periodIndex] = true;
        hasSpecificPeriod = true;
      }
    }
    const primary = list[0];
    const computed = hasSpecificPeriod
      ? computeShiftAndHoursFromPeriods(periods)
      : { shift: primary.shift || 'morning', hours: primary.hours || 4 };
    const allJustified = list.every((d) => !!d.justified);
    const latestJust = list.find((d) => d.justified && d.justifiedAtMs);
    const noteItem = list.find((d) => d.note && d.note.trim().length > 0);
    const carriedItem = list.find((d) => d.carriedFromDate);

    out[studentId] = {
      studentId,
      classId: primary.classId,
      shift: computed.shift,
      hours: computed.hours,
      periods: hasSpecificPeriod ? periods : undefined,
      justified: allJustified,
      note: noteItem?.note || '',
      ...(carriedItem?.carriedFromDate ? { carriedFromDate: carriedItem.carriedFromDate } : {}),
      recordedByUid: primary.recordedByUid,
      recordedByName: primary.recordedByName,
      recordedAtMs: primary.recordedAtMs,
      ...(allJustified && latestJust
        ? {
            justifiedByUid: latestJust.justifiedByUid,
            justifiedBy: latestJust.justifiedBy,
            justifiedAtMs: latestJust.justifiedAtMs,
          }
        : {}),
    };
  }
  return out;
}

export interface SnapshotSyncMeta {
  fromCache: boolean;
  hasPendingWrites: boolean;
}

export function subscribeOptionADayAbsences(params: {
  schoolId: string;
  dayId: string;
  isFullAccess: boolean;
  assignedClasses: string[];
  onAbsences: (
    absences: Record<string, StudentAbsenceEntry>,
    docs: PeriodAbsenceDoc[],
    meta?: SnapshotSyncMeta
  ) => void;
  onError?: (error: unknown) => void;
}): Unsubscribe {
  const { schoolId, dayId, isFullAccess, assignedClasses, onAbsences, onError } = params;
  const colRef = collection(db, 'schools', schoolId, 'days', dayId, 'absences');
  const path = `schools/${schoolId}/days/${dayId}/absences`;

  if (isFullAccess) {
    return onSnapshot(
      colRef,
      (snap) => {
        const docs = snap.docs.map((d) => d.data() as PeriodAbsenceDoc);
        onAbsences(buildStudentAbsencesFromPeriodDocs(docs), docs, {
          fromCache: snap.metadata.fromCache,
          hasPendingWrites: snap.metadata.hasPendingWrites,
        });
      },
      (error) => {
        if (isFirestoreTransientOfflineError(error)) return;
        console.warn('[firestore]', OperationType.LIST, path, error);
        onError?.(error);
      }
    );
  }

  const uniqueClasses = Array.from(new Set(assignedClasses.filter(Boolean)));
  if (uniqueClasses.length === 0) {
    onAbsences({}, [], { fromCache: true, hasPendingWrites: false });
    return () => {};
  }

  // Chunk into batches of <= 30 for Firestore `in` operator limit
  const chunks: string[][] = [];
  for (let i = 0; i < uniqueClasses.length; i += 30) {
    chunks.push(uniqueClasses.slice(i, i + 30));
  }

  const chunkDocs = new Map<number, PeriodAbsenceDoc[]>();
  const chunkMeta = new Map<number, SnapshotSyncMeta>();
  const emitMerged = () => {
    const all: PeriodAbsenceDoc[] = [];
    for (const arr of chunkDocs.values()) {
      all.push(...arr);
    }
    let anyPending = false;
    let allFromCache = chunkMeta.size > 0;
    for (const m of chunkMeta.values()) {
      if (m.hasPendingWrites) anyPending = true;
      if (!m.fromCache) allFromCache = false;
    }
    onAbsences(buildStudentAbsencesFromPeriodDocs(all), all, {
      fromCache: allFromCache,
      hasPendingWrites: anyPending,
    });
  };

  const unsubs: Unsubscribe[] = chunks.map((chunk, idx) =>
    onSnapshot(
      query(colRef, where('classId', 'in', chunk)),
      (snap) => {
        chunkDocs.set(
          idx,
          snap.docs.map((d) => d.data() as PeriodAbsenceDoc)
        );
        chunkMeta.set(idx, {
          fromCache: snap.metadata.fromCache,
          hasPendingWrites: snap.metadata.hasPendingWrites,
        });
        emitMerged();
      },
      (error) => {
        if (isFirestoreTransientOfflineError(error)) return;
        console.warn('[firestore]', OperationType.LIST, path, error);
        onError?.(error);
      }
    )
  );

  return () => {
    for (const u of unsubs) u();
  };
}

export async function pushPeriodCheckOptionA(params: {
  schoolId: string;
  dayId: string;
  info: PeriodCheckInfo;
}): Promise<void> {
  const { schoolId, dayId, info } = params;
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  assertValidAsciiId(schoolId, 64);
  assertValidDateId(dayId);
  const checkDocId = encodePeriodCheckDocId(info.classId, info.periodIndex);
  const path = `schools/${schoolId}/days/${dayId}/periodChecks/${checkDocId}`;
  const ref = doc(db, 'schools', schoolId, 'days', dayId, 'periodChecks', checkDocId);

  try {
    const snap = await getDocSafeForWrite(ref);
    const payload = {
      checkDocId,
      schoolId,
      dayId,
      classId: info.classId.slice(0, 32),
      periodIndex: info.periodIndex,
      ...(info.room ? { room: info.room.slice(0, 40) } : {}),
      checkedByUid: uid,
      checkedByName: (info.checkedByName || '').trim().slice(0, 80) || 'عضو الطاقم',
      checkedAtMs: info.checkedAtMs,
      absentCount: Math.max(0, Math.min(100, Math.round(info.absentCount || 0))),
    };
    if (!snap || !snap.exists()) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    if (!isFirestoreTransientOfflineError(error)) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }
}

export function subscribeOptionAPeriodChecks(params: {
  schoolId: string;
  dayId: string;
  isFullAccess: boolean;
  assignedClasses: string[];
  onPeriodChecks: (checks: Record<string, PeriodCheckInfo>) => void;
  onError?: (error: unknown) => void;
}): Unsubscribe {
  const { schoolId, dayId, isFullAccess, assignedClasses, onPeriodChecks, onError } = params;
  const colRef = collection(db, 'schools', schoolId, 'days', dayId, 'periodChecks');
  const path = `schools/${schoolId}/days/${dayId}/periodChecks`;

  const mapDocsToRecord = (list: PeriodCheckInfo[]) => {
    const out: Record<string, PeriodCheckInfo> = {};
    for (const item of list) {
      out[`${item.classId}::${item.periodIndex}`] = item;
    }
    return out;
  };

  if (isFullAccess) {
    return onSnapshot(
      colRef,
      (snap) => {
        onPeriodChecks(mapDocsToRecord(snap.docs.map((d) => d.data() as PeriodCheckInfo)));
      },
      (error) => {
        if (isFirestoreTransientOfflineError(error)) return;
        console.warn('[firestore]', OperationType.LIST, path, error);
        onError?.(error);
      }
    );
  }

  const uniqueClasses = Array.from(new Set(assignedClasses.filter(Boolean))).slice(0, 30);
  if (uniqueClasses.length === 0) {
    onPeriodChecks({});
    return () => {};
  }

  return onSnapshot(
    query(colRef, where('classId', 'in', uniqueClasses)),
    (snap) => {
      onPeriodChecks(mapDocsToRecord(snap.docs.map((d) => d.data() as PeriodCheckInfo)));
    },
    (error) => {
      if (isFirestoreTransientOfflineError(error)) return;
      console.warn('[firestore]', OperationType.LIST, path, error);
      onError?.(error);
    }
  );
}

export async function setDismissedCarryOverOptionA(params: {
  schoolId: string;
  dayId: string;
  studentId: string;
  classId: string;
  dismissed: boolean;
}): Promise<void> {
  const { schoolId, dayId, studentId, classId, dismissed } = params;
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  assertValidAsciiId(schoolId, 64);
  assertValidDateId(dayId);
  const dismissedDocId = encodeDismissedDocId(studentId);
  const ref = doc(db, 'schools', schoolId, 'days', dayId, 'dismissed', dismissedDocId);
  try {
    if (!dismissed) {
      await deleteDoc(ref);
    } else {
      await setDoc(ref, {
        dismissedDocId,
        schoolId,
        dayId,
        studentId: studentId.slice(0, 128),
        classId: classId.slice(0, 32),
        dismissedByUid: uid,
        createdAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal
  }
}

export function subscribeOptionADismissed(params: {
  schoolId: string;
  dayId: string;
  isFullAccess: boolean;
  assignedClasses: string[];
  onDismissed: (dismissed: Record<string, boolean>) => void;
  onError?: (error: unknown) => void;
}): Unsubscribe {
  const { schoolId, dayId, isFullAccess, assignedClasses, onDismissed, onError } = params;
  const colRef = collection(db, 'schools', schoolId, 'days', dayId, 'dismissed');
  const path = `schools/${schoolId}/days/${dayId}/dismissed`;

  const toMap = (items: Array<{ studentId?: string }>) => {
    const out: Record<string, boolean> = {};
    for (const item of items) {
      if (item.studentId) out[item.studentId] = true;
    }
    return out;
  };

  if (isFullAccess) {
    return onSnapshot(
      colRef,
      (snap) => onDismissed(toMap(snap.docs.map((d) => d.data() as { studentId?: string }))),
      (error) => {
        if (isFirestoreTransientOfflineError(error)) return;
        console.warn('[firestore]', OperationType.LIST, path, error);
        onError?.(error);
      }
    );
  }

  const uniqueClasses = Array.from(new Set(assignedClasses.filter(Boolean))).slice(0, 30);
  if (uniqueClasses.length === 0) {
    onDismissed({});
    return () => {};
  }
  return onSnapshot(
    query(colRef, where('classId', 'in', uniqueClasses)),
    (snap) => onDismissed(toMap(snap.docs.map((d) => d.data() as { studentId?: string }))),
    (error) => {
      if (isFirestoreTransientOfflineError(error)) return;
      console.warn('[firestore]', OperationType.LIST, path, error);
      onError?.(error);
    }
  );
}

export interface StaffSummaryDoc {
  summaryId: 'summary';
  schoolId: string;
  dayId: string;
  teacherAbsences: TeacherAbsenceEntry[];
  supervisorAbsences: SupervisorAbsenceEntry[];
  actionsTaken: string;
  studentAbsenceNotes: string;
  advisorNotes: string;
  vicePrincipalNotes: string;
  principalNotes: string;
  hourlyVolumePerStudent: number;
  updatedByUid: string;
  updatedAtMs: number;
}

export async function pushStaffSummaryOptionA(params: {
  schoolId: string;
  dayId: string;
  record: DailyRecord;
}): Promise<void> {
  const { schoolId, dayId, record } = params;
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  assertValidAsciiId(schoolId, 64);
  assertValidDateId(dayId);
  const path = `schools/${schoolId}/days/${dayId}/staffSummary/summary`;
  const ref = doc(db, 'schools', schoolId, 'days', dayId, 'staffSummary', 'summary');

  const payload = {
    summaryId: 'summary',
    schoolId,
    dayId,
    teacherAbsences: record.teacherAbsences.slice(0, 120),
    supervisorAbsences: record.supervisorAbsences.slice(0, 60),
    actionsTaken: (record.actionsTaken || '').slice(0, 2000),
    studentAbsenceNotes: (record.studentAbsenceNotes || '').slice(0, 2000),
    advisorNotes: (record.advisorNotes || '').slice(0, 2000),
    vicePrincipalNotes: (record.vicePrincipalNotes || '').slice(0, 2000),
    principalNotes: (record.principalNotes || '').slice(0, 2000),
    hourlyVolumePerStudent: Number(record.hourlyVolumePerStudent || 7),
    updatedByUid: uid,
    updatedAtMs: Date.now(),
  };

  try {
    const snap = await getDocSafeForWrite(ref);
    if (!snap || !snap.exists()) {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeOptionAStaffSummary(params: {
  schoolId: string;
  dayId: string;
  onSummary: (docData: StaffSummaryDoc, isRemoteWrite: boolean) => void;
  onError?: (error: unknown) => void;
}): Unsubscribe {
  const { schoolId, dayId, onSummary, onError } = params;
  const currentUid = auth.currentUser?.uid || '';
  const path = `schools/${schoolId}/days/${dayId}/staffSummary/summary`;
  return onSnapshot(
    doc(db, 'schools', schoolId, 'days', dayId, 'staffSummary', 'summary'),
    (snap) => {
      if (!snap.exists()) return;
      const data = snap.data() as StaffSummaryDoc;
      const isRemote = !!data.updatedByUid && data.updatedByUid !== currentUid;
      if (snap.metadata.hasPendingWrites && !isRemote) return;
      onSummary(data, isRemote);
    },
    (error) => {
      if (isFirestoreTransientOfflineError(error)) return;
      console.warn('[firestore]', OperationType.GET, path, error);
      onError?.(error);
    }
  );
}

export function subscribeOptionADayAuditLogs(params: {
  schoolId: string;
  dayId: string;
  isFullAccess: boolean;
  assignedClasses: string[];
  onLogs: (logs: AuditLogEntry[]) => void;
  onError?: (error: unknown) => void;
}): Unsubscribe {
  const { schoolId, dayId, isFullAccess, assignedClasses, onLogs, onError } = params;
  const colRef = collection(db, 'schools', schoolId, 'days', dayId, 'auditLogs');
  const path = `schools/${schoolId}/days/${dayId}/auditLogs`;

  const sortLogs = (items: AuditLogEntry[]) =>
    [...items].sort((a, b) => (b.timestampMs || 0) - (a.timestampMs || 0));

  if (isFullAccess) {
    return onSnapshot(
      colRef,
      (snap) => {
        const list = snap.docs.map((d) => {
          const data = d.data() as AuditLogEntry & { logId?: string };
          return { ...data, id: data.id || data.logId || d.id };
        });
        onLogs(sortLogs(list));
      },
      (error) => {
        if (isFirestoreTransientOfflineError(error)) return;
        console.warn('[firestore]', OperationType.LIST, path, error);
        onError?.(error);
      }
    );
  }

  const uniqueClasses = Array.from(new Set(assignedClasses.filter(Boolean))).slice(0, 30);
  if (uniqueClasses.length === 0) {
    onLogs([]);
    return () => {};
  }
  return onSnapshot(
    query(colRef, where('classId', 'in', uniqueClasses)),
    (snap) => {
      const list = snap.docs.map((d) => {
        const data = d.data() as AuditLogEntry & { logId?: string };
        return { ...data, id: data.id || data.logId || d.id };
      });
      onLogs(sortLogs(list));
    },
    (error) => {
      if (isFirestoreTransientOfflineError(error)) return;
      console.warn('[firestore]', OperationType.LIST, path, error);
      onError?.(error);
    }
  );
}

export async function bootstrapMissingWorkspaceConfigIfAdmin(params: {
  schoolId: string;
  state: AppState;
  workspace: CloudWorkspaceDoc;
  staffEntries: PublicStaffDirectoryEntry[];
}): Promise<void> {
  const { schoolId, state, workspace, staffEntries } = params;
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  assertValidAsciiId(schoolId, 64);

  try {
    const schedSnap = await getDoc(doc(db, 'schools', schoolId, 'appConfig', 'schedule'));
    if (!schedSnap.exists()) {
      await pushAppConfigSchedule({ schoolId, state });
    }
  } catch {
    // Non-fatal
  }

  try {
    const dirSnap = await getDoc(doc(db, 'schools', schoolId, 'publicDirectory', 'staff'));
    if (!dirSnap.exists() && staffEntries.length > 0) {
      await pushPublicStaffDirectory({ schoolId, entries: staffEntries });
    }
  } catch {
    // Non-fatal
  }

  const classesList = state.classes || [];
  if (classesList.length > 0) {
    try {
      const grouped = new Map<string, Student[]>();
      for (const cls of classesList) {
        grouped.set(cls, []);
      }
      for (const st of state.students || []) {
        const arr = grouped.get(st.classId) || [];
        arr.push(st);
        grouped.set(st.classId, arr);
      }

      const missingClasses: string[] = [];
      await Promise.all(
        classesList.map(async (cls) => {
          try {
            const docId = encodeAsciiDocId('cls_', cls);
            const snap = await getDoc(doc(db, 'schools', schoolId, 'classRosters', docId));
            if (!snap.exists()) {
              missingClasses.push(cls);
            }
          } catch {
            // Non-fatal
          }
        })
      );

      for (const cls of missingClasses) {
        await pushClassRoster({
          schoolId,
          classId: cls,
          students: grouped.get(cls) || [],
          workspace,
        });
      }
    } catch {
      // Non-fatal
    }
  }
}

export async function forceFetchOptionAConfigAndRosters(params: {
  schoolId: string;
  classIds: string[];
  includeNotices: boolean;
}): Promise<{
  schedule: AppConfigScheduleDoc | null;
  notices: AppConfigNoticesDoc | null;
  rosters: Array<{ classId: string; students: Student[] }>;
}> {
  const { schoolId, classIds, includeNotices } = params;
  assertValidAsciiId(schoolId, 64);
  const uniqueClasses = Array.from(new Set(classIds.filter(Boolean))).slice(0, 60);

  const [schedSnap, noticesSnap, rosterSnaps] = await Promise.all([
    getDocFromServer(doc(db, 'schools', schoolId, 'appConfig', 'schedule')).catch(() => null),
    includeNotices
      ? getDocFromServer(doc(db, 'schools', schoolId, 'appConfig', 'notices')).catch(() => null)
      : Promise.resolve(null),
    Promise.all(
      uniqueClasses.map(async (classId) => {
        const classDocId = encodeAsciiDocId('cls_', classId);
        try {
          const snap = await getDocFromServer(
            doc(db, 'schools', schoolId, 'classRosters', classDocId)
          );
          if (!snap.exists()) return null;
          const data = snap.data() as Partial<ClassRosterDoc>;
          if (!Array.isArray(data.students)) return null;
          return { classId: data.classId || classId, students: data.students };
        } catch {
          return null;
        }
      })
    ),
  ]);

  return {
    schedule:
      schedSnap && schedSnap.exists() ? (schedSnap.data() as AppConfigScheduleDoc) : null,
    notices:
      noticesSnap && noticesSnap.exists() ? (noticesSnap.data() as AppConfigNoticesDoc) : null,
    rosters: rosterSnaps.filter(
      (item): item is { classId: string; students: Student[] } => item !== null
    ),
  };
}

export async function forceFetchOptionADayState(params: {
  schoolId: string;
  dayId: string;
  prevDayId: string;
  isFullAccess: boolean;
  assignedClasses: string[];
  includeStaffSummary: boolean;
}): Promise<{
  todayAbsences: Record<string, StudentAbsenceEntry>;
  prevAbsences: Record<string, StudentAbsenceEntry>;
  periodChecks: Record<string, PeriodCheckInfo>;
  dismissed: Record<string, boolean>;
  auditLogs: AuditLogEntry[];
  staffSummary: StaffSummaryDoc | null;
}> {
  const { schoolId, dayId, prevDayId, isFullAccess, assignedClasses, includeStaffSummary } = params;
  assertValidAsciiId(schoolId, 64);
  assertValidDateId(dayId);
  assertValidDateId(prevDayId);

  const uniqueClasses = Array.from(new Set(assignedClasses.filter(Boolean)));
  const classChunks: string[][] = [];
  for (let i = 0; i < uniqueClasses.length; i += 30) {
    classChunks.push(uniqueClasses.slice(i, i + 30));
  }

  const fetchCollectionFromServer = async <T>(colPath: [string, ...string[]]): Promise<T[]> => {
    const colRef = collection(db, ...colPath);
    if (isFullAccess) {
      const snap = await getDocsFromServer(colRef);
      return snap.docs.map((d) => d.data() as T);
    }
    if (classChunks.length === 0) return [];
    const results = await Promise.all(
      classChunks.map(async (chunk) => {
        const snap = await getDocsFromServer(query(colRef, where('classId', 'in', chunk)));
        return snap.docs.map((d) => d.data() as T);
      })
    );
    return results.flat();
  };

  const [todayDocs, prevDocs, checkDocs, dismissedDocs, rawLogs, staffSnap] = await Promise.all([
    fetchCollectionFromServer<PeriodAbsenceDoc>(['schools', schoolId, 'days', dayId, 'absences']),
    fetchCollectionFromServer<PeriodAbsenceDoc>(['schools', schoolId, 'days', prevDayId, 'absences']),
    fetchCollectionFromServer<PeriodCheckInfo>(['schools', schoolId, 'days', dayId, 'periodChecks']),
    fetchCollectionFromServer<{ studentId?: string }>(['schools', schoolId, 'days', dayId, 'dismissed']),
    fetchCollectionFromServer<AuditLogEntry & { logId?: string }>([
      'schools',
      schoolId,
      'days',
      dayId,
      'auditLogs',
    ]).catch(() => [] as Array<AuditLogEntry & { logId?: string }>),
    includeStaffSummary
      ? getDocFromServer(doc(db, 'schools', schoolId, 'days', dayId, 'staffSummary', 'summary')).catch(
          () => null
        )
      : Promise.resolve(null),
  ]);

  const periodChecks: Record<string, PeriodCheckInfo> = {};
  for (const item of checkDocs) {
    periodChecks[`${item.classId}::${item.periodIndex}`] = item;
  }

  const dismissed: Record<string, boolean> = {};
  for (const item of dismissedDocs) {
    if (item.studentId) dismissed[item.studentId] = true;
  }

  const auditLogs: AuditLogEntry[] = rawLogs
    .map((data) => ({ ...data, id: data.id || data.logId || '' }))
    .sort((a, b) => (b.timestampMs || 0) - (a.timestampMs || 0));

  const staffSummary =
    staffSnap && staffSnap.exists() ? (staffSnap.data() as StaffSummaryDoc) : null;

  return {
    todayAbsences: buildStudentAbsencesFromPeriodDocs(todayDocs),
    prevAbsences: buildStudentAbsencesFromPeriodDocs(prevDocs),
    periodChecks,
    dismissed,
    auditLogs,
    staffSummary,
  };
}


