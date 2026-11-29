import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const app = initializeApp(firebaseConfig);

function initDb(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = initDb();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const FIREBASE_META = {
  projectId: firebaseConfig.projectId,
  firestoreDatabaseId: firebaseConfig.firestoreDatabaseId,
};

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
  errorCode: string;
  collection: string | null;
  operationType: OperationType;
  path: string | null;
  projectId: string;
  databaseId: string;
  missingKeys?: string[];
  invalidKeys?: string[];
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

function extractFirebaseErrorCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const rawCode = (error as { code?: unknown }).code;
    if (typeof rawCode === 'string' && rawCode.trim()) {
      return rawCode.trim();
    }
  }
  const msg = error instanceof Error ? error.message : String(error || '');
  const codeMatch = /\[code=([a-z0-9\-_/]+)\]/i.exec(msg) || /\((auth\/[a-z0-9\-]+|firestore\/[a-z0-9\-]+)\)/i.exec(msg);
  if (codeMatch) return codeMatch[1];
  if (msg.toLowerCase().includes('missing or insufficient permissions')) {
    return 'permission-denied';
  }
  if (msg.toLowerCase().includes('auth uid mismatch') || msg.toLowerCase().includes('not authenticated')) {
    return 'unauthenticated';
  }
  if (msg.toLowerCase().includes('unavailable') || msg.toLowerCase().includes('offline')) {
    return 'unavailable';
  }
  return 'unknown';
}

function extractCollectionFromPath(path: string | null): string | null {
  if (!path) return null;
  const parts = path.split('/').filter(Boolean);
  // Pattern: users/{uid}/{collection}/{docId?}
  if (parts.length >= 3 && parts[0] === 'users') {
    return parts[2];
  }
  return parts[0] || null;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
  diagnostics?: { missingKeys?: string[]; invalidKeys?: string[] }
): never {
  const errorCode = extractFirebaseErrorCode(error);
  const collectionName = extractCollectionFromPath(path);
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    errorCode,
    collection: collectionName,
    operationType,
    path,
    projectId: firebaseConfig.projectId,
    databaseId: firebaseConfig.firestoreDatabaseId,
    ...(diagnostics?.missingKeys && diagnostics.missingKeys.length > 0
      ? { missingKeys: diagnostics.missingKeys }
      : {}),
    ...(diagnostics?.invalidKeys && diagnostics.invalidKeys.length > 0
      ? { invalidKeys: diagnostics.invalidKeys }
      : {}),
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
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<{ online: boolean; message?: string }> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { online: true };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.toLowerCase().includes('the client is offline')) {
      console.error('Please check your Firebase configuration — client is offline.');
      return { online: false, message: 'Koneksi ke Firestore sedang offline.' };
    }
    // Permission denied on /test/connection confirms live server round-trip
    return { online: true };
  }
}
