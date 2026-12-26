import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  browserLocalPersistence,
  getAuth,
  setPersistence,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const app = initializeApp(firebaseConfig);
export const db = (() => {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        experimentalLongPollingOptions: { timeoutSeconds: 30 },
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
})();
export const auth = getAuth(app);

export function isFirestoreTransientOfflineError(error: unknown): boolean {
  if (!error) return false;
  const code = (error as { code?: string })?.code || '';
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'firestore/unavailable' ||
    msg.includes('the client is offline') ||
    msg.includes('could not reach cloud firestore backend')
  );
}

export const authPersistenceReady: Promise<void> =
  typeof window !== 'undefined'
    ? setPersistence(auth, browserLocalPersistence).catch(() => {
        // Fallback silently if storage persistence is restricted in this context
      })
    : Promise.resolve();

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionCheckInFlight = false;
let onlineRetryRegistered = false;

function scheduleOnlineRetry() {
  if (typeof window === 'undefined' || onlineRetryRegistered) return;
  onlineRetryRegistered = true;
  window.addEventListener(
    'online',
    () => {
      onlineRetryRegistered = false;
      void testConnection();
    },
    { once: true }
  );
}

async function testConnection() {
  if (connectionCheckInFlight) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    scheduleOnlineRetry();
    return;
  }
  connectionCheckInFlight = true;
  try {
    await authPersistenceReady;
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (code === 'permission-denied' || code === 'firestore/permission-denied') {
      // Backend is reachable; default-deny rule blocked the synthetic probe path as expected.
      return;
    }
    if (isFirestoreTransientOfflineError(error)) {
      console.warn('Firestore connection deferred: backend temporarily unavailable; will reconnect automatically.');
      scheduleOnlineRetry();
    }
  } finally {
    connectionCheckInFlight = false;
  }
}

if (typeof window !== 'undefined') {
  const kickOffCheck = () => {
    window.setTimeout(() => {
      void testConnection();
    }, 1200);
  };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    scheduleOnlineRetry();
  } else if (document.readyState === 'complete') {
    kickOffCheck();
  } else {
    window.addEventListener('load', kickOffCheck, { once: true });
  }
}
