import { db, auth } from './localStore';

export { db, auth };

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

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map((provider) => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || [],
    },
    operationType,
    path,
  };
  console.warn('LocalStorage Error: ', JSON.stringify(errInfo));
  return errInfo;
}

export function getUserDocId(): string {
  const activePhone = localStorage.getItem('earnova_logged_in_phone');
  if (activePhone) {
    return activePhone;
  }
  if (auth.currentUser) {
    return auth.currentUser.uid;
  }
  return '';
}

export function isUserAdmin(): boolean {
  const activePhone = localStorage.getItem('earnova_logged_in_phone');
  return activePhone === '0926193920';
}

export function logoutUser(): void {
  localStorage.removeItem('earnova_logged_in_phone');
}
