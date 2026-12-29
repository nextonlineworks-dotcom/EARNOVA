// Pure localStorage-backed drop-in replacement for Firebase Firestore & Auth.
// Supports documents, subcollections, queries, real-time onSnapshot listeners
// (including cross-tab storage sync), Timestamps, and FieldValue sentinels.

const STORAGE_KEY = 'earnova_local_db_v1';
const LEGACY_PROFILES_KEY = 'earnova_local_profiles';
const LOGGED_IN_PHONE_KEY = 'earnova_logged_in_phone';

type Listener = () => void;

const listeners = new Set<Listener>();
let memoryFallbackStore: Record<string, Record<string, any>> = {};
let storageListenerAttached = false;

export class Timestamp {
  seconds: number;
  nanoseconds: number;

  constructor(seconds: number, nanoseconds = 0) {
    this.seconds = seconds;
    this.nanoseconds = nanoseconds;
  }

  static now(): Timestamp {
    return Timestamp.fromMillis(Date.now());
  }

  static fromDate(date: Date): Timestamp {
    return Timestamp.fromMillis(date.getTime());
  }

  static fromMillis(ms: number): Timestamp {
    const seconds = Math.floor(ms / 1000);
    const nanoseconds = (ms - seconds * 1000) * 1e6;
    return new Timestamp(seconds, nanoseconds);
  }

  toMillis(): number {
    return this.seconds * 1000 + Math.floor(this.nanoseconds / 1e6);
  }

  toDate(): Date {
    return new Date(this.toMillis());
  }

  valueOf(): string {
    return String(this.toMillis());
  }

  toJSON() {
    return { __localType: 'Timestamp', ms: this.toMillis() };
  }
}

interface FieldOp {
  __localOp: 'increment' | 'arrayUnion' | 'arrayRemove' | 'serverTimestamp' | 'deleteField';
  value?: any;
  values?: any[];
}

function isFieldOp(val: any): val is FieldOp {
  return !!val && typeof val === 'object' && typeof val.__localOp === 'string';
}

export function increment(n: number): FieldOp {
  return { __localOp: 'increment', value: n };
}

export function arrayUnion(...elements: any[]): FieldOp {
  return { __localOp: 'arrayUnion', values: elements };
}

export function arrayRemove(...elements: any[]): FieldOp {
  return { __localOp: 'arrayRemove', values: elements };
}

export function serverTimestamp(): FieldOp {
  return { __localOp: 'serverTimestamp' };
}

export function deleteField(): FieldOp {
  return { __localOp: 'deleteField' };
}

function serializeValue(val: any): any {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (val instanceof Timestamp) {
    return { __localType: 'Timestamp', ms: val.toMillis() };
  }
  if (val instanceof Date) {
    return { __localType: 'Timestamp', ms: val.getTime() };
  }
  if (isFieldOp(val)) {
    if (val.__localOp === 'serverTimestamp') {
      return { __localType: 'Timestamp', ms: Date.now() };
    }
    return undefined;
  }
  if (Array.isArray(val)) {
    return val.map((item) => serializeValue(item));
  }
  if (typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      const sv = serializeValue(v);
      if (sv !== undefined) out[k] = sv;
    }
    return out;
  }
  return val;
}

function deserializeValue(val: any): any {
  if (val === null || val === undefined) return val;
  if (Array.isArray(val)) {
    return val.map((item) => deserializeValue(item));
  }
  if (typeof val === 'object') {
    if (val.__localType === 'Timestamp' && typeof val.ms === 'number') {
      return Timestamp.fromMillis(val.ms);
    }
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = deserializeValue(v);
    }
    return out;
  }
  return val;
}

function clonePlain<T>(val: T): T {
  return deserializeValue(serializeValue(val));
}

function deepEqual(a: any, b: any): boolean {
  const va = toComparable(a);
  const vb = toComparable(b);
  if (va === vb) return true;
  if (typeof va !== typeof vb || va === null || vb === null) return false;
  if (Array.isArray(va) && Array.isArray(vb)) {
    if (va.length !== vb.length) return false;
    return va.every((item, i) => deepEqual(item, vb[i]));
  }
  if (typeof va === 'object' && typeof vb === 'object') {
    const ka = Object.keys(va);
    const kb = Object.keys(vb);
    if (ka.length !== kb.length) return false;
    return ka.every((k) => deepEqual(va[k], vb[k]));
  }
  return false;
}

function toComparable(val: any): any {
  if (val instanceof Timestamp) return val.toMillis();
  if (val instanceof Date) return val.getTime();
  if (val && typeof val === 'object' && val.__localType === 'Timestamp') return val.ms;
  return val;
}

function loadStore(): Record<string, Record<string, any>> {
  let store: Record<string, Record<string, any>> = {};
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        store = parsed;
      }
    }
  } catch {
    store = { ...memoryFallbackStore };
  }

  // Merge any legacy profiles stored in earnove_local_profiles into users collection
  try {
    const legacyRaw = typeof localStorage !== 'undefined' ? localStorage.getItem(LEGACY_PROFILES_KEY) : null;
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw);
      if (legacy && typeof legacy === 'object') {
        if (!store.users) store.users = {};
        for (const [uid, profile] of Object.entries(legacy)) {
          if (!store.users[uid] && profile && typeof profile === 'object') {
            store.users[uid] = serializeValue(profile);
          }
        }
      }
    }
  } catch {
    // Ignore malformed legacy cache
  }

  // One-time starter seed on fresh browser storage so Admin & promo codes work immediately
  try {
    if (typeof localStorage !== 'undefined' && !localStorage.getItem('earnova_local_seeded_v1')) {
      localStorage.setItem('earnova_local_seeded_v1', '1');
      if (!store.users) store.users = {};
      if (!store.users['0926193920']) {
        store.users['0926193920'] = {
          personal: 0,
          income: 0,
          workDeposit: 0,
          status: 'active',
          currentLevel: 'VIP5',
          phoneNumber: '0926193920',
          fullName: 'Admin Council',
          password: '85212121',
          invitedBy: '',
          createdAt: new Date().toISOString(),
        };
      }
      if (!store.promo_codes) {
        const nowMs = Date.now();
        store.promo_codes = {
          WELCOME50: {
            code: 'WELCOME50',
            type: 'gift_box',
            amount: 50,
            maxUses: 100,
            maxUsesPerUser: 1,
            usageLimit: 100,
            claimedCount: 0,
            claimedUsers: [],
            targetUser: '',
            createdAt: { __localType: 'Timestamp', ms: nowMs },
          },
          LUCKY100: {
            code: 'LUCKY100',
            type: 'lucky_wheel',
            amount: 1,
            maxUses: 100,
            maxUsesPerUser: 1,
            usageLimit: 100,
            claimedCount: 0,
            claimedUsers: [],
            targetUser: '',
            createdAt: { __localType: 'Timestamp', ms: nowMs - 1000 },
          },
        };
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    }
  } catch {
    // Ignore storage access errors
  }

  return store;
}

function saveStore(store: Record<string, Record<string, any>>): void {
  memoryFallbackStore = store;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
      // Keep earnove_local_profiles in sync for fast bootstrap
      if (store.users) {
        const plainUsers: Record<string, any> = {};
        for (const [uid, data] of Object.entries(store.users)) {
          plainUsers[uid] = deserializeValue(data);
        }
        localStorage.setItem(LEGACY_PROFILES_KEY, JSON.stringify(plainUsers));
      }
    }
  } catch (err) {
    console.warn('localStorage write warning (falling back to memory):', err);
  }
  notifyListeners();
}

function notifyListeners(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch (err) {
      console.warn('localStore listener error:', err);
    }
  });
}

function ensureStorageListener(): void {
  if (storageListenerAttached || typeof window === 'undefined') return;
  storageListenerAttached = true;
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY || e.key === LEGACY_PROFILES_KEY) {
      notifyListeners();
    }
    if (e.key === LOGGED_IN_PHONE_KEY) {
      notifyAuthListeners();
    }
  });
}

function generateId(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let id = '';
  for (let i = 0; i < 20; i++) {
    id += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return id;
}

function getNested(obj: any, path: string): any {
  const parts = path.split('.');
  let curr = obj;
  for (const part of parts) {
    if (curr === null || curr === undefined || typeof curr !== 'object') return undefined;
    curr = curr[part];
  }
  return curr;
}

function applyFieldValue(existing: any, incoming: any): any {
  if (isFieldOp(incoming)) {
    switch (incoming.__localOp) {
      case 'increment': {
        const base = typeof existing === 'number' && !isNaN(existing) ? existing : 0;
        const delta = typeof incoming.value === 'number' && !isNaN(incoming.value) ? incoming.value : 0;
        return Number((base + delta).toFixed(6));
      }
      case 'arrayUnion': {
        const arr = Array.isArray(existing) ? [...existing] : [];
        for (const item of incoming.values || []) {
          const serialized = serializeValue(item);
          if (!arr.some((x) => deepEqual(x, serialized))) {
            arr.push(serialized);
          }
        }
        return arr;
      }
      case 'arrayRemove': {
        const arr = Array.isArray(existing) ? [...existing] : [];
        const toRemove = (incoming.values || []).map((item) => serializeValue(item));
        return arr.filter((x) => !toRemove.some((r) => deepEqual(x, r)));
      }
      case 'serverTimestamp':
        return { __localType: 'Timestamp', ms: Date.now() };
      case 'deleteField':
        return DELETE_SENTINEL;
    }
  }
  return serializeValue(incoming);
}

const DELETE_SENTINEL = Symbol('DELETE_FIELD');

function setNested(target: Record<string, any>, fieldPath: string, value: any): void {
  const parts = fieldPath.split('.');
  let curr: Record<string, any> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (!curr[key] || typeof curr[key] !== 'object' || Array.isArray(curr[key])) {
      curr[key] = {};
    }
    curr = curr[key];
  }
  const last = parts[parts.length - 1];
  const nextVal = applyFieldValue(curr[last], value);
  if (nextVal === DELETE_SENTINEL) {
    delete curr[last];
  } else if (nextVal !== undefined) {
    curr[last] = nextVal;
  }
}

function deepMerge(target: Record<string, any>, source: Record<string, any>): Record<string, any> {
  const result: Record<string, any> = { ...target };
  for (const [key, val] of Object.entries(source)) {
    if (key.includes('.')) {
      setNested(result, key, val);
    } else if (isFieldOp(val)) {
      const applied = applyFieldValue(result[key], val);
      if (applied === DELETE_SENTINEL) {
        delete result[key];
      } else if (applied !== undefined) {
        result[key] = applied;
      }
    } else if (
      val !== null &&
      typeof val === 'object' &&
      !Array.isArray(val) &&
      !(val instanceof Timestamp) &&
      !(val instanceof Date) &&
      val.__localType !== 'Timestamp' &&
      result[key] &&
      typeof result[key] === 'object' &&
      !Array.isArray(result[key])
    ) {
      result[key] = deepMerge(result[key], val);
    } else {
      const serialized = serializeValue(val);
      if (serialized !== undefined) {
        result[key] = serialized;
      }
    }
  }
  return result;
}

// --- Reference & Query types ---

export interface LocalDatabase {
  type: 'firestore';
  app: any;
}

export interface CollectionReference<T = any> {
  type: 'collection';
  firestore: LocalDatabase;
  path: string;
  id: string;
  _raw?: T;
}

export interface DocumentReference<T = any> {
  type: 'document';
  firestore: LocalDatabase;
  collectionPath: string;
  id: string;
  path: string;
  _raw?: T;
}

type QueryConstraint =
  | { kind: 'where'; field: string; op: string; value: any }
  | { kind: 'orderBy'; field: string; dir: 'asc' | 'desc' }
  | { kind: 'limit'; count: number };

export interface Query<T = any> {
  type: 'query';
  firestore: LocalDatabase;
  collectionPath: string;
  path: string;
  constraints: QueryConstraint[];
  _raw?: T;
}

export const db: LocalDatabase = {
  type: 'firestore',
  app: { name: '[LOCAL]' },
};

export function collection(parent: any, ...segments: string[]): CollectionReference {
  const cleaned = segments
    .flatMap((s) => String(s || '').split('/'))
    .filter(Boolean);
  let base = '';
  if (parent && parent.type === 'document') {
    base = parent.path;
  } else if (parent && parent.type === 'collection') {
    base = parent.path;
  }
  const fullPath = [base, ...cleaned].filter(Boolean).join('/');
  const parts = fullPath.split('/');
  return {
    type: 'collection',
    firestore: db,
    path: fullPath,
    id: parts[parts.length - 1] || '',
  };
}

export function doc(parent: any, ...segments: string[]): DocumentReference {
  const cleaned = segments
    .flatMap((s) => String(s || '').split('/'))
    .filter(Boolean);
  let fullPath = '';
  if (parent && parent.type === 'collection') {
    const docId = cleaned.length > 0 ? cleaned.join('/') : generateId();
    fullPath = `${parent.path}/${docId}`;
  } else if (parent && parent.type === 'document') {
    fullPath = [parent.path, ...cleaned].filter(Boolean).join('/');
  } else {
    fullPath = cleaned.join('/');
  }
  const parts = fullPath.split('/');
  const id = parts.pop() || generateId();
  const collectionPath = parts.join('/');
  return {
    type: 'document',
    firestore: db,
    collectionPath,
    id,
    path: collectionPath ? `${collectionPath}/${id}` : id,
  };
}

export function where(field: string, op: string, value: any): QueryConstraint {
  return { kind: 'where', field, op, value };
}

export function orderBy(field: string, dir: 'asc' | 'desc' = 'asc'): QueryConstraint {
  return { kind: 'orderBy', field, dir };
}

export function limit(count: number): QueryConstraint {
  return { kind: 'limit', count };
}

export function query(target: CollectionReference | Query, ...constraints: QueryConstraint[]): Query {
  if (target.type === 'query') {
    return {
      ...target,
      constraints: [...target.constraints, ...constraints],
    };
  }
  return {
    type: 'query',
    firestore: db,
    collectionPath: target.path,
    path: target.path,
    constraints,
  };
}

function makeDocSnapshot(ref: DocumentReference, raw: any | undefined) {
  const existsFlag = raw !== undefined && raw !== null;
  const hydrated = existsFlag ? deserializeValue(raw) : undefined;
  return {
    id: ref.id,
    ref,
    exists: () => existsFlag,
    data: () => (hydrated !== undefined ? clonePlain(hydrated) : undefined),
    get: (fieldPath: string) => (hydrated !== undefined ? getNested(hydrated, fieldPath) : undefined),
  };
}

function matchesConstraint(data: Record<string, any>, c: Extract<QueryConstraint, { kind: 'where' }>): boolean {
  const left = toComparable(getNested(data, c.field));
  const right = toComparable(c.value);

  switch (c.op) {
    case '==':
      return deepEqual(left, right);
    case '!=':
      return !deepEqual(left, right);
    case '<':
      return left !== undefined && right !== undefined && left < right;
    case '<=':
      return left !== undefined && right !== undefined && left <= right;
    case '>':
      return left !== undefined && right !== undefined && left > right;
    case '>=':
      return left !== undefined && right !== undefined && left >= right;
    case 'in':
      return Array.isArray(c.value) && c.value.some((v) => deepEqual(left, toComparable(v)));
    case 'not-in':
      return Array.isArray(c.value) && !c.value.some((v) => deepEqual(left, toComparable(v)));
    case 'array-contains':
      return Array.isArray(left) && left.some((v) => deepEqual(toComparable(v), right));
    case 'array-contains-any':
      return (
        Array.isArray(left) &&
        Array.isArray(c.value) &&
        left.some((item) => c.value.some((target) => deepEqual(toComparable(item), toComparable(target))))
      );
    default:
      return true;
  }
}

function compareValues(a: any, b: any): number {
  const va = toComparable(a);
  const vb = toComparable(b);
  if (va === vb) return 0;
  if (va === undefined || va === null) return -1;
  if (vb === undefined || vb === null) return 1;
  if (typeof va === 'number' && typeof vb === 'number') return va - vb;
  return String(va).localeCompare(String(vb));
}

function buildQuerySnapshot(target: CollectionReference | Query) {
  const store = loadStore();
  const collectionPath = target.type === 'query' ? target.collectionPath : target.path;
  const colData = store[collectionPath] || {};
  const constraints = target.type === 'query' ? target.constraints : [];

  let entries = Object.entries(colData).map(([id, raw]) => ({
    id,
    raw,
    data: deserializeValue(raw) as Record<string, any>,
  }));

  for (const c of constraints) {
    if (c.kind === 'where') {
      entries = entries.filter((entry) => matchesConstraint(entry.data, c));
    }
  }

  const orderConstraints = constraints.filter(
    (c): c is Extract<QueryConstraint, { kind: 'orderBy' }> => c.kind === 'orderBy'
  );
  if (orderConstraints.length > 0) {
    entries.sort((a, b) => {
      for (const oc of orderConstraints) {
        const cmp = compareValues(getNested(a.data, oc.field), getNested(b.data, oc.field));
        if (cmp !== 0) return oc.dir === 'desc' ? -cmp : cmp;
      }
      return 0;
    });
  }

  const limitConstraint = constraints.find(
    (c): c is Extract<QueryConstraint, { kind: 'limit' }> => c.kind === 'limit'
  );
  if (limitConstraint && limitConstraint.count >= 0) {
    entries = entries.slice(0, limitConstraint.count);
  }

  const docs = entries.map((entry) => {
    const ref: DocumentReference = {
      type: 'document',
      firestore: db,
      collectionPath,
      id: entry.id,
      path: `${collectionPath}/${entry.id}`,
    };
    return makeDocSnapshot(ref, entry.raw);
  });

  return {
    docs,
    size: docs.length,
    empty: docs.length === 0,
    forEach: (cb: (docSnap: ReturnType<typeof makeDocSnapshot>) => void) => {
      docs.forEach(cb);
    },
    docChanges: () => [],
  };
}

export async function getDoc(ref: DocumentReference) {
  const store = loadStore();
  const raw = store[ref.collectionPath]?.[ref.id];
  return makeDocSnapshot(ref, raw);
}

export async function getDocFromServer(ref: DocumentReference) {
  return getDoc(ref);
}

export async function getDocs(target: CollectionReference | Query) {
  return buildQuerySnapshot(target);
}

export async function setDoc(
  ref: DocumentReference,
  data: Record<string, any>,
  options?: { merge?: boolean }
): Promise<void> {
  const store = loadStore();
  if (!store[ref.collectionPath]) store[ref.collectionPath] = {};
  const existing = options?.merge ? store[ref.collectionPath][ref.id] || {} : {};
  store[ref.collectionPath][ref.id] = options?.merge
    ? deepMerge(existing, data)
    : deepMerge({}, data);
  saveStore(store);
}

export async function addDoc(
  colRef: CollectionReference,
  data: Record<string, any>
): Promise<DocumentReference> {
  const id = generateId();
  const ref = doc(colRef, id);
  await setDoc(ref, data);
  return ref;
}

export async function updateDoc(
  ref: DocumentReference,
  data: Record<string, any>
): Promise<void> {
  const store = loadStore();
  if (!store[ref.collectionPath]) store[ref.collectionPath] = {};
  const existing = store[ref.collectionPath][ref.id] || {};
  store[ref.collectionPath][ref.id] = deepMerge(existing, data);
  saveStore(store);
}

export async function deleteDoc(ref: DocumentReference): Promise<void> {
  const store = loadStore();
  if (store[ref.collectionPath] && ref.id in store[ref.collectionPath]) {
    delete store[ref.collectionPath][ref.id];
    saveStore(store);
  }
}

export function onSnapshot(
  target: DocumentReference | CollectionReference | Query,
  onNext: (snap: any) => void,
  onError?: (err: any) => void
): () => void {
  ensureStorageListener();
  let active = true;

  const emit = () => {
    if (!active) return;
    try {
      if (target.type === 'document') {
        const store = loadStore();
        const raw = store[target.collectionPath]?.[target.id];
        onNext(makeDocSnapshot(target, raw));
      } else {
        onNext(buildQuerySnapshot(target));
      }
    } catch (err) {
      if (onError) onError(err);
    }
  };

  listeners.add(emit);
  queueMicrotask(emit);

  return () => {
    active = false;
    listeners.delete(emit);
  };
}

// --- Compatibility exports for firebase/app, firebase/firestore, firebase/auth ---

export function initializeApp(_config?: any) {
  return { name: '[LOCAL]' };
}

export function getFirestore(_app?: any, _databaseId?: string) {
  return db;
}

export function initializeFirestore(_app?: any, _settings?: any, _databaseId?: string) {
  return db;
}

export function persistentLocalCache(_opts?: any) {
  return {};
}

export function persistentMultipleTabManager() {
  return {};
}

export function memoryLocalCache() {
  return {};
}

// --- Local Auth Shim ---

export interface LocalUser {
  uid: string;
  phoneNumber: string | null;
  email: string | null;
  emailVerified: boolean;
  isAnonymous: boolean;
  tenantId: string | null;
  providerData: { providerId: string; email: string | null }[];
}

const authListeners = new Set<(user: LocalUser | null) => void>();

let cachedLocalPhone: string | null = null;
let cachedLocalUser: LocalUser | null = null;

function getCurrentLocalUser(): LocalUser | null {
  try {
    const phone = typeof localStorage !== 'undefined' ? localStorage.getItem(LOGGED_IN_PHONE_KEY) : null;
    if (!phone) {
      cachedLocalPhone = null;
      cachedLocalUser = null;
      return null;
    }
    if (cachedLocalUser && cachedLocalPhone === phone) {
      return cachedLocalUser;
    }
    cachedLocalPhone = phone;
    cachedLocalUser = {
      uid: phone,
      phoneNumber: phone,
      email: null,
      emailVerified: false,
      isAnonymous: true,
      tenantId: null,
      providerData: [],
    };
    return cachedLocalUser;
  } catch {
    return null;
  }
}

function notifyAuthListeners(): void {
  const user = getCurrentLocalUser();
  authListeners.forEach((cb) => {
    try {
      cb(user);
    } catch (err) {
      console.warn('localAuth listener error:', err);
    }
  });
}

export const auth = {
  get currentUser(): LocalUser | null {
    return getCurrentLocalUser();
  },
  async signOut(): Promise<void> {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(LOGGED_IN_PHONE_KEY);
      }
    } catch {}
    notifyAuthListeners();
  },
};

export function getAuth(_app?: any) {
  return auth;
}

export function onAuthStateChanged(_authObj: any, callback: (user: LocalUser | null) => void): () => void {
  ensureStorageListener();
  authListeners.add(callback);
  queueMicrotask(() => callback(getCurrentLocalUser()));
  return () => {
    authListeners.delete(callback);
  };
}

export async function signOut(_authObj?: any): Promise<void> {
  await auth.signOut();
}

export async function signInWithEmailAndPassword(_authObj: any, email: string, _password: string) {
  const uid = email.split('@')[0] || 'local_user';
  try {
    localStorage.setItem(LOGGED_IN_PHONE_KEY, uid);
  } catch {}
  notifyAuthListeners();
  return { user: getCurrentLocalUser() };
}

export async function createUserWithEmailAndPassword(_authObj: any, email: string, _password: string) {
  return signInWithEmailAndPassword(_authObj, email, _password);
}
