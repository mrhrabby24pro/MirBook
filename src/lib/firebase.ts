import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export const SUPER_ADMIN_EMAIL = 'mrhrabby24pro@gmail.com';

export const SCHEMA_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  ID_MAX_LENGTH: 128,
  USERNAME_MIN: 3,
  USERNAME_MAX: 32,
  USERNAME_PATTERN: /^[a-zA-Z0-9_.-]+$/,
  FULL_NAME_MIN: 1,
  FULL_NAME_MAX: 120,
  EMAIL_MIN: 3,
  EMAIL_MAX: 320,
  PHOTO_URL_MAX: 80000,
  BIO_MAX: 300,
  PHONE_MAX: 30,
  LOCATION_MAX: 80,
  WEBSITE_MAX: 200,
  TITLE_MIN: 1,
  TITLE_MAX: 120,
  NOTES_MAX: 2000,
  MESSAGE_MAX: 1000,
  CONVERSATION_PREVIEW_MAX: 500,
  POST_CAPTION_MAX: 2000,
  POST_IMAGE_MAX: 280000,
  COMMENT_MAX: 600,
  VOICE_DATA_MAX: 160000,
  VOICE_DURATION_MAX: 60,
  NOTIFICATION_TEXT_MAX: 300,
  COVER_URL_MAX: 180000,
  CALL_SDP_MAX: 20000,
  OLD_PROFILE_PHOTOS_MAX: 5,
  BLOCK_REASON_MAX: 200,
} as const;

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

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

void testConnection();
