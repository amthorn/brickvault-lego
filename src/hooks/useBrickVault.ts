import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGooglePopup,
  signOutUser,
} from '../firebase';
import seedRaw from '../data/seedCollection.json';
import {
  BagLog,
  BagWeightEntry,
  LegoSet,
  PortfolioSnapshot,
  PublicShareConfig,
  PublicShareDoc,
  SharedSetSummary,
  SharedWishlistSummary,
  WishlistItem,
  WishlistPriority,
} from '../types';
import { computePortfolioSummary, parseBuildMinutes } from '../utils/stats';

function getTodaySnapshotDate(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function makeSnapshotDocId(uid: string, date: string): string {
  return `${uid}_${date}`;
}

function generateShareToken(): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  const bytes = new Uint8Array(24);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let token = '';
  for (let i = 0; i < bytes.length; i += 1) {
    token += alphabet[bytes[i] % alphabet.length];
  }
  return token;
}

const OFFLINE_CACHE_KEY = 'brickvault_offline_cache_v1';

interface OfflineVaultCache {
  uid: string;
  savedAt: string;
  sets: LegoSet[];
  snapshots: PortfolioSnapshot[];
  wishlist?: WishlistItem[];
}

function readOfflineVaultCache(): OfflineVaultCache | null {
  try {
    const raw = window.localStorage.getItem(OFFLINE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflineVaultCache;
    if (!parsed || !Array.isArray(parsed.sets)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeOfflineVaultCache(payload: OfflineVaultCache): void {
  try {
    window.localStorage.setItem(OFFLINE_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors in restricted browsing modes
  }
}

interface SeedBagEntry {
  bag: string;
  originalOz: number | null;
  bagOz: number | null;
  repackagedOz: number | null;
  startPage: string;
  note: string;
}

interface SeedBagLog {
  setNumber: string;
  setName: string;
  bucketWeightOz: number | null;
  targetWeightOz: number | null;
  entries: SeedBagEntry[];
}

interface SeedPayload {
  sets: Omit<LegoSet, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>[];
  bagLogs: SeedBagLog[];
}

const seedData = seedRaw as SeedPayload;

function cleanSetNumber(raw: string): string {
  return raw.trim().replace(/[^A-Za-z0-9-]/g, '').slice(0, 32);
}

function makeSetDocId(uid: string, setNumber: string): string {
  return `${uid}_${cleanSetNumber(setNumber)}`;
}

function makeBagLogDocId(uid: string, setNumber: string): string {
  return `${uid}_bag_${cleanSetNumber(setNumber)}`;
}

function makeBagEntryDocId(uid: string, setNumber: string, entryKey: string): string {
  const cleanKey = entryKey.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 48);
  return `${uid}_${cleanSetNumber(setNumber)}_${cleanKey}`;
}

function buildPreviewSets(): LegoSet[] {
  return seedData.sets.map((s) => ({
    ...s,
    id: `preview_${s.setNumber}`,
  }));
}

function buildPreviewBags(): BagLog[] {
  return seedData.bagLogs.map((b) => ({
    id: `preview_bag_${b.setNumber}`,
    setNumber: b.setNumber,
    setName: b.setName,
    bucketWeightOz: b.bucketWeightOz,
    targetWeightOz: b.targetWeightOz,
    entries: b.entries.map((e, idx) => ({
      ...e,
      id: `preview_entry_${b.setNumber}_${idx}`,
      setNumber: b.setNumber,
      entryKey: `seed_${idx + 1}`,
      sortOrder: idx,
    })),
  }));
}

interface StoredBagLogDoc {
  id: string;
  ownerId: string;
  setNumber: string;
  setName: string;
  bucketWeightOz: number | null;
  targetWeightOz: number | null;
  createdAt: string;
  updatedAt: string;
}

export function useBrickVault() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [offlineCache, setOfflineCache] = useState<OfflineVaultCache | null>(() =>
    typeof window !== 'undefined' ? readOfflineVaultCache() : null
  );
  const [cloudSets, setCloudSets] = useState<LegoSet[]>([]);
  const [cloudBagHeaders, setCloudBagHeaders] = useState<StoredBagLogDoc[]>([]);
  const [cloudBagEntries, setCloudBagEntries] = useState<BagWeightEntry[]>([]);
  const [cloudSnapshots, setCloudSnapshots] = useState<PortfolioSnapshot[]>([]);
  const [cloudWishlist, setCloudWishlist] = useState<WishlistItem[]>([]);
  const [activeShare, setActiveShare] = useState<PublicShareDoc | null>(null);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [authPopupError, setAuthPopupError] = useState<string | null>(null);
  const seededUidRef = useRef<string | null>(null);
  const lastWrittenSnapshotSigRef = useRef<string | null>(null);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const previewSets = useMemo(() => buildPreviewSets(), []);
  const previewBags = useMemo(() => buildPreviewBags(), []);

  const seedOwnerCollection = useCallback(async (uid: string, force = false) => {
    setSeeding(true);
    try {
      const now = new Date().toISOString();

      // Always fetch owner's existing docs via scoped queries to preserve immutable createdAt
      const [existingSetsSnap, existingBagsSnap, existingEntriesSnap] = await Promise.all([
        getDocs(query(collection(db, 'lego_sets'), where('ownerId', '==', uid))),
        getDocs(query(collection(db, 'bag_logs'), where('ownerId', '==', uid))),
        getDocs(query(collection(db, 'bag_entries'), where('ownerId', '==', uid))),
      ]);

      if (!force && !existingSetsSnap.empty) {
        setSeeding(false);
        return 0;
      }

      const existingSetCreatedAt: Record<string, string> = {};
      existingSetsSnap.forEach((d) => {
        const ca = d.data().createdAt;
        if (typeof ca === 'string' && ca.length > 0) existingSetCreatedAt[d.id] = ca;
      });

      const existingBagCreatedAt: Record<string, string> = {};
      existingBagsSnap.forEach((d) => {
        const ca = d.data().createdAt;
        if (typeof ca === 'string' && ca.length > 0) existingBagCreatedAt[d.id] = ca;
      });

      const existingEntryCreatedAt: Record<string, string> = {};
      existingEntriesSnap.forEach((d) => {
        const ca = d.data().createdAt;
        if (typeof ca === 'string' && ca.length > 0) existingEntryCreatedAt[d.id] = ca;
      });

      const allOps: Array<{
        col: 'lego_sets' | 'bag_logs' | 'bag_entries';
        id: string;
        data: Record<string, unknown>;
      }> = [];

      for (const s of seedData.sets) {
        const setNum = cleanSetNumber(s.setNumber);
        const docId = makeSetDocId(uid, setNum);
        allOps.push({
          col: 'lego_sets',
          id: docId,
          data: {
            ownerId: uid,
            setNumber: setNum,
            name: s.name.slice(0, 160),
            year: Math.round(Number(s.year) || 2024),
            partCount: Math.round(Number(s.partCount) || 0),
            theme: (s.theme || 'Other').slice(0, 80),
            quantity: Math.max(1, Math.round(Number(s.quantity) || 1)),
            actuallyPaid:
              s.actuallyPaid !== null && s.actuallyPaid !== undefined
                ? Number(s.actuallyPaid)
                : null,
            retailPrice: Number(s.retailPrice) || 0,
            marketValueUsed: Number(s.marketValueUsed) || 0,
            marketValueSealed: Number(s.marketValueSealed) || 0,
            condition: (s.condition || 'Built/Complete').slice(0, 40),
            storageMedium: (s.storageMedium || 'Unassigned').slice(0, 60),
            purchaseDate: (s.purchaseDate || '').slice(0, 32),
            purchaseApproxDate: (s.purchaseApproxDate || '').slice(0, 64),
            buildTime: (s.buildTime || '').slice(0, 32),
            buildMinutes: s.buildMinutes !== null && s.buildMinutes !== undefined ? Math.round(s.buildMinutes) : null,
            models: s.models !== null && s.models !== undefined ? Math.round(s.models) : null,
            sections: s.sections !== null && s.sections !== undefined ? Math.round(s.sections) : null,
            steps: s.steps !== null && s.steps !== undefined ? Math.round(s.steps) : null,
            books: s.books !== null && s.books !== undefined ? Math.round(s.books) : null,
            haveBox: Boolean(s.haveBox),
            repetitiveness: (s.repetitiveness || '').slice(0, 32),
            ageRating: (s.ageRating || '').slice(0, 24),
            retired: Boolean(s.retired),
            notes: (s.notes || '').slice(0, 1000),
            imageUrl: (s.imageUrl || '').slice(0, 500),
            setUrl: (s.setUrl || '').slice(0, 500),
            createdAt: existingSetCreatedAt[docId] || now,
            updatedAt: now,
          },
        });
      }

      for (const b of seedData.bagLogs) {
        const setNum = cleanSetNumber(b.setNumber);
        const logDocId = makeBagLogDocId(uid, setNum);
        allOps.push({
          col: 'bag_logs',
          id: logDocId,
          data: {
            ownerId: uid,
            setNumber: setNum,
            setName: b.setName.slice(0, 160),
            bucketWeightOz: b.bucketWeightOz !== null && b.bucketWeightOz !== undefined ? Number(b.bucketWeightOz) : null,
            targetWeightOz: b.targetWeightOz !== null && b.targetWeightOz !== undefined ? Number(b.targetWeightOz) : null,
            createdAt: existingBagCreatedAt[logDocId] || now,
            updatedAt: now,
          },
        });

        b.entries.forEach((e, idx) => {
          const entryKey = `seed_${idx + 1}`;
          const entryDocId = makeBagEntryDocId(uid, setNum, entryKey);
          allOps.push({
            col: 'bag_entries',
            id: entryDocId,
            data: {
              ownerId: uid,
              setNumber: setNum,
              entryKey,
              bag: String(e.bag || idx + 1).slice(0, 32),
              sortOrder: idx,
              originalOz: e.originalOz !== null && e.originalOz !== undefined ? Number(e.originalOz) : null,
              bagOz: e.bagOz !== null && e.bagOz !== undefined ? Number(e.bagOz) : null,
              repackagedOz: e.repackagedOz !== null && e.repackagedOz !== undefined ? Number(e.repackagedOz) : null,
              startPage: (e.startPage || '').slice(0, 64),
              note: (e.note || '').slice(0, 300),
              createdAt: existingEntryCreatedAt[entryDocId] || now,
              updatedAt: now,
            },
          });
        });
      }

      for (let i = 0; i < allOps.length; i += 45) {
        const chunk = allOps.slice(i, i + 45);
        const batch = writeBatch(db);
        for (const op of chunk) {
          batch.set(doc(db, op.col, op.id), op.data, { merge: false });
        }
        await batch.commit();
      }

      setSeeding(false);
      return seedData.sets.length;
    } catch (err) {
      setSeeding(false);
      handleFirestoreError(err, OperationType.WRITE, 'lego_sets');
    }
  }, []);

  useEffect(() => {
    let unsubSets: (() => void) | null = null;
    let unsubBags: (() => void) | null = null;
    let unsubEntries: (() => void) | null = null;
    let unsubSnapshots: (() => void) | null = null;
    let unsubWishlist: (() => void) | null = null;
    let unsubShare: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, (currentUser) => {
      unsubSets?.();
      unsubSets = null;
      unsubBags?.();
      unsubBags = null;
      unsubEntries?.();
      unsubEntries = null;
      unsubSnapshots?.();
      unsubSnapshots = null;
      unsubWishlist?.();
      unsubWishlist = null;
      unsubShare?.();
      unsubShare = null;

      setUser(currentUser);
      setAuthReady(true);

      if (!currentUser) {
        setCloudSets([]);
        setCloudBagHeaders([]);
        setCloudBagEntries([]);
        setCloudSnapshots([]);
        setCloudWishlist([]);
        setActiveShare(null);
        setLoadingCloud(false);
        return;
      }

      setLoadingCloud(true);
      setErrorMsg(null);

      unsubSets = onSnapshot(
        query(collection(db, 'lego_sets'), where('ownerId', '==', currentUser.uid)),
        (snap) => {
          const items: LegoSet[] = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<LegoSet, 'id'>),
          }));
          setCloudSets(items);
          setLoadingCloud(false);

          if (items.length === 0 && seededUidRef.current !== currentUser.uid) {
            seededUidRef.current = currentUser.uid;
            seedOwnerCollection(currentUser.uid, false).catch((e) => {
              setErrorMsg(e instanceof Error ? e.message : String(e));
            });
          }
        },
        (err) => {
          setLoadingCloud(false);
          try {
            handleFirestoreError(err, OperationType.LIST, 'lego_sets');
          } catch (formatted) {
            setErrorMsg(formatted instanceof Error ? formatted.message : String(formatted));
          }
        }
      );

      unsubBags = onSnapshot(
        query(collection(db, 'bag_logs'), where('ownerId', '==', currentUser.uid)),
        (snap) => {
          const items: StoredBagLogDoc[] = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<StoredBagLogDoc, 'id'>),
          }));
          setCloudBagHeaders(items);
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, 'bag_logs');
          } catch (formatted) {
            setErrorMsg(formatted instanceof Error ? formatted.message : String(formatted));
          }
        }
      );

      unsubEntries = onSnapshot(
        query(collection(db, 'bag_entries'), where('ownerId', '==', currentUser.uid)),
        (snap) => {
          const items: BagWeightEntry[] = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<BagWeightEntry, 'id'>),
          }));
          setCloudBagEntries(items);
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, 'bag_entries');
          } catch (formatted) {
            setErrorMsg(formatted instanceof Error ? formatted.message : String(formatted));
          }
        }
      );

      unsubSnapshots = onSnapshot(
        query(collection(db, 'portfolio_snapshots'), where('ownerId', '==', currentUser.uid)),
        (snap) => {
          const items: PortfolioSnapshot[] = snap.docs
            .map((d) => ({
              id: d.id,
              ...(d.data() as Omit<PortfolioSnapshot, 'id'>),
            }))
            .sort((a, b) => a.date.localeCompare(b.date));
          setCloudSnapshots(items);
        },
        (err) => {
          try {
            handleFirestoreError(err, OperationType.LIST, 'portfolio_snapshots');
          } catch {
            // Non-fatal: history chart falls back cleanly to live current point
          }
        }
      );

      unsubWishlist = onSnapshot(
        query(collection(db, 'wishlist_items'), where('ownerId', '==', currentUser.uid)),
        (snap) => {
          const priorityRank: Record<WishlistPriority, number> = {
            must_have: 0,
            high: 1,
            nice_to_have: 2,
          };
          const items: WishlistItem[] = snap.docs
            .map((d) => ({
              id: d.id,
              ...(d.data() as Omit<WishlistItem, 'id'>),
            }))
            .sort((a, b) => {
              const pa = priorityRank[a.priority] ?? 1;
              const pb = priorityRank[b.priority] ?? 1;
              if (pa !== pb) return pa - pb;
              return (b.updatedAt || '').localeCompare(a.updatedAt || '');
            });
          setCloudWishlist(items);
        },
        () => {
          // Non-fatal if rules are rolling out or offline
        }
      );

      unsubShare = onSnapshot(
        query(collection(db, 'public_shares'), where('ownerId', '==', currentUser.uid)),
        (snap) => {
          if (snap.empty) {
            setActiveShare(null);
            return;
          }
          const docs = snap.docs
            .map((d) => d.data() as PublicShareDoc)
            .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
          setActiveShare(docs[0] || null);
        },
        () => {
          // Non-fatal if rules are rolling out or offline
        }
      );
    });

    return () => {
      unsubAuth();
      unsubSets?.();
      unsubBags?.();
      unsubEntries?.();
      unsubSnapshots?.();
      unsubWishlist?.();
      unsubShare?.();
    };
  }, [seedOwnerCollection]);

  const ensureSignedIn = useCallback(async (): Promise<User | null> => {
    setAuthPopupError(null);
    if (auth.currentUser) return auth.currentUser;
    try {
      const cred = await signInWithGooglePopup();
      const signedIn = cred?.user ?? auth.currentUser;
      if (signedIn && seededUidRef.current !== signedIn.uid) {
        seededUidRef.current = signedIn.uid;
        await seedOwnerCollection(signedIn.uid, false);
      }
      return signedIn;
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request' ||
        code === 'auth/unauthorized-domain'
      ) {
        setAuthPopupError(code);
      } else {
        setAuthPopupError(err instanceof Error ? err.message : 'Sign-in failed');
      }
      return null;
    }
  }, [seedOwnerCollection]);

  const handleSignOut = useCallback(async () => {
    seededUidRef.current = null;
    setAuthPopupError(null);
    setOfflineCache(null);
    try {
      window.localStorage.removeItem(OFFLINE_CACHE_KEY);
    } catch {
      // Ignore storage access errors
    }
    await signOutUser();
  }, []);

  const findExistingCreatedAt = useCallback(
    async (colName: 'lego_sets' | 'bag_logs', uid: string, docId: string): Promise<string | null> => {
      const snap = await getDocs(query(collection(db, colName), where('ownerId', '==', uid)));
      for (const d of snap.docs) {
        if (d.id === docId) {
          const ca = d.data().createdAt;
          if (typeof ca === 'string' && ca.length > 0) return ca;
        }
      }
      return null;
    },
    []
  );

  const saveSet = useCallback(
    async (
      input: Omit<LegoSet, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ) => {
      const currentUser = await ensureSignedIn();
      if (!currentUser) return false;

      const cleanNum = cleanSetNumber(input.setNumber);
      const docId =
        existingId && !existingId.startsWith('preview_')
          ? existingId
          : makeSetDocId(currentUser.uid, cleanNum);
      const now = new Date().toISOString();

      let createdAt = cloudSets.find((s) => s.id === docId)?.createdAt || null;
      if (!createdAt) {
        createdAt = await findExistingCreatedAt('lego_sets', currentUser.uid, docId);
      }

      const payload = {
        ownerId: currentUser.uid,
        setNumber: cleanNum,
        name: input.name.trim().slice(0, 160),
        year: Math.max(1950, Math.min(2035, Math.round(Number(input.year) || new Date().getFullYear()))),
        partCount: Math.max(0, Math.min(500000, Math.round(Number(input.partCount) || 0))),
        theme: (input.theme || 'Other').trim().slice(0, 80),
        quantity: Math.max(1, Math.min(999, Math.round(Number(input.quantity) || 1))),
        actuallyPaid:
          input.actuallyPaid !== null &&
          input.actuallyPaid !== undefined &&
          Number.isFinite(Number(input.actuallyPaid))
            ? Math.max(0, Math.min(1000000, Math.round(Number(input.actuallyPaid) * 100) / 100))
            : null,
        retailPrice: Math.max(0, Math.min(1000000, Math.round((Number(input.retailPrice) || 0) * 100) / 100)),
        marketValueUsed: Math.max(0, Math.min(1000000, Math.round((Number(input.marketValueUsed) || 0) * 100) / 100)),
        marketValueSealed: Math.max(0, Math.min(1000000, Math.round((Number(input.marketValueSealed) || 0) * 100) / 100)),
        condition: (input.condition || 'Built/Complete').slice(0, 40),
        storageMedium: (input.storageMedium || 'Unassigned').slice(0, 60),
        purchaseDate: (input.purchaseDate || '').slice(0, 32),
        purchaseApproxDate: (input.purchaseApproxDate || '').slice(0, 64),
        buildTime: (input.buildTime || '').slice(0, 32),
        buildMinutes: parseBuildMinutes(input.buildTime || ''),
        models:
          input.models !== null && input.models !== undefined
            ? Math.max(0, Math.min(500, Math.round(Number(input.models))))
            : null,
        sections:
          input.sections !== null && input.sections !== undefined
            ? Math.max(0, Math.min(500, Math.round(Number(input.sections))))
            : null,
        steps:
          input.steps !== null && input.steps !== undefined
            ? Math.max(0, Math.min(50000, Math.round(Number(input.steps))))
            : null,
        books:
          input.books !== null && input.books !== undefined
            ? Math.max(0, Math.min(100, Math.round(Number(input.books))))
            : null,
        haveBox: Boolean(input.haveBox),
        repetitiveness: (input.repetitiveness || '').slice(0, 32),
        ageRating: (input.ageRating || '').slice(0, 24),
        retired: Boolean(input.retired),
        notes: (input.notes || '').slice(0, 1000),
        imageUrl: (input.imageUrl || '').slice(0, 500),
        setUrl: (input.setUrl || '').slice(0, 500),
        createdAt: createdAt || now,
        updatedAt: now,
      };

      try {
        await setDoc(doc(db, 'lego_sets', docId), payload);
        return true;
      } catch (err) {
        try {
          handleFirestoreError(err, createdAt ? OperationType.UPDATE : OperationType.CREATE, `lego_sets/${docId}`);
        } catch (formatted) {
          setErrorMsg(formatted instanceof Error ? formatted.message : String(formatted));
        }
        return false;
      }
    },
    [cloudSets, ensureSignedIn, findExistingCreatedAt]
  );

  const deleteSet = useCallback(
    async (setItem: LegoSet) => {
      const currentUser = await ensureSignedIn();
      if (!currentUser) return false;
      const docId = setItem.id.startsWith('preview_')
        ? makeSetDocId(currentUser.uid, setItem.setNumber)
        : setItem.id;
      try {
        await deleteDoc(doc(db, 'lego_sets', docId));
        return true;
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.DELETE, `lego_sets/${docId}`);
        } catch (formatted) {
          setErrorMsg(formatted instanceof Error ? formatted.message : String(formatted));
        }
        return false;
      }
    },
    [ensureSignedIn]
  );

  const createBagLog = useCallback(
    async (log: {
      setNumber: string;
      setName: string;
      bucketWeightOz: number | null;
      targetWeightOz: number | null;
    }) => {
      const currentUser = await ensureSignedIn();
      if (!currentUser) return false;

      const setNum = cleanSetNumber(log.setNumber);
      const docId = makeBagLogDocId(currentUser.uid, setNum);
      const now = new Date().toISOString();

      let createdAt = cloudBagHeaders.find((b) => b.id === docId)?.createdAt || null;
      if (!createdAt) {
        createdAt = await findExistingCreatedAt('bag_logs', currentUser.uid, docId);
      }

      const payload = {
        ownerId: currentUser.uid,
        setNumber: setNum,
        setName: log.setName.trim().slice(0, 160),
        bucketWeightOz:
          log.bucketWeightOz !== null && log.bucketWeightOz !== undefined
            ? Math.max(0, Math.min(500, Number(log.bucketWeightOz)))
            : null,
        targetWeightOz:
          log.targetWeightOz !== null && log.targetWeightOz !== undefined
            ? Math.max(0, Math.min(500, Number(log.targetWeightOz)))
            : null,
        createdAt: createdAt || now,
        updatedAt: now,
      };

      try {
        await setDoc(doc(db, 'bag_logs', docId), payload);
        return true;
      } catch (err) {
        try {
          handleFirestoreError(err, createdAt ? OperationType.UPDATE : OperationType.CREATE, `bag_logs/${docId}`);
        } catch (formatted) {
          setErrorMsg(formatted instanceof Error ? formatted.message : String(formatted));
        }
        return false;
      }
    },
    [cloudBagHeaders, ensureSignedIn, findExistingCreatedAt]
  );

  const addBagEntry = useCallback(
    async (entry: {
      setNumber: string;
      bag: string;
      sortOrder: number;
      originalOz: number | null;
      bagOz: number | null;
      repackagedOz: number | null;
      startPage: string;
      note: string;
    }) => {
      const currentUser = await ensureSignedIn();
      if (!currentUser) return false;

      const setNum = cleanSetNumber(entry.setNumber);
      const entryKey = `bag_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const docId = makeBagEntryDocId(currentUser.uid, setNum, entryKey);
      const now = new Date().toISOString();

      const payload = {
        ownerId: currentUser.uid,
        setNumber: setNum,
        entryKey,
        bag: entry.bag.trim().slice(0, 32),
        sortOrder: Math.max(0, Math.min(1000, Math.round(entry.sortOrder))),
        originalOz: entry.originalOz !== null ? Math.max(0, Math.min(500, Number(entry.originalOz))) : null,
        bagOz: entry.bagOz !== null ? Math.max(0, Math.min(500, Number(entry.bagOz))) : null,
        repackagedOz: entry.repackagedOz !== null ? Math.max(0, Math.min(500, Number(entry.repackagedOz))) : null,
        startPage: entry.startPage.trim().slice(0, 64),
        note: entry.note.trim().slice(0, 300),
        createdAt: now,
        updatedAt: now,
      };

      try {
        await setDoc(doc(db, 'bag_entries', docId), payload);
        return true;
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.CREATE, `bag_entries/${docId}`);
        } catch (formatted) {
          setErrorMsg(formatted instanceof Error ? formatted.message : String(formatted));
        }
        return false;
      }
    },
    [ensureSignedIn]
  );

  const deleteBagEntry = useCallback(
    async (entry: BagWeightEntry) => {
      const currentUser = await ensureSignedIn();
      if (!currentUser) return false;
      const docId = entry.id.startsWith('preview_')
        ? makeBagEntryDocId(currentUser.uid, entry.setNumber, entry.entryKey)
        : entry.id;
      try {
        await deleteDoc(doc(db, 'bag_entries', docId));
        return true;
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.DELETE, `bag_entries/${docId}`);
        } catch (formatted) {
          setErrorMsg(formatted instanceof Error ? formatted.message : String(formatted));
        }
        return false;
      }
    },
    [ensureSignedIn]
  );

  const reimportSpreadsheet = useCallback(async () => {
    const currentUser = await ensureSignedIn();
    if (!currentUser) return 0;
    return seedOwnerCollection(currentUser.uid, true);
  }, [ensureSignedIn, seedOwnerCollection]);

  const assembledCloudBags: BagLog[] = useMemo(() => {
    const entriesBySet: Record<string, BagWeightEntry[]> = {};
    for (const e of cloudBagEntries) {
      if (!entriesBySet[e.setNumber]) entriesBySet[e.setNumber] = [];
      entriesBySet[e.setNumber].push(e);
    }
    for (const list of Object.values(entriesBySet)) {
      list.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    }
    return cloudBagHeaders
      .map((h) => ({
        ...h,
        entries: entriesBySet[h.setNumber] || [],
      }))
      .sort((a, b) => a.setName.localeCompare(b.setName));
  }, [cloudBagHeaders, cloudBagEntries]);

  const cachedSetsForUser = useMemo(() => {
    if (!offlineCache || offlineCache.sets.length === 0) return null;
    if (user && offlineCache.uid === user.uid) return offlineCache.sets;
    if (!user && (!authReady || !isOnline)) return offlineCache.sets;
    return null;
  }, [offlineCache, user, authReady, isOnline]);

  const usingOfflineCache = useMemo(() => {
    if (!cachedSetsForUser) return false;
    if (!isOnline) return true;
    if (user && loadingCloud && cloudSets.length === 0) return true;
    if (!authReady) return true;
    return false;
  }, [cachedSetsForUser, isOnline, user, loadingCloud, cloudSets.length, authReady]);

  const baseSets = useMemo(() => {
    if (user) {
      if (cloudSets.length > 0) return cloudSets;
      if ((loadingCloud || !isOnline) && cachedSetsForUser) return cachedSetsForUser;
      return !seeding ? cloudSets : previewSets;
    }
    if (cachedSetsForUser && (!isOnline || !authReady)) {
      return cachedSetsForUser;
    }
    return previewSets;
  }, [user, cloudSets, loadingCloud, isOnline, cachedSetsForUser, seeding, previewSets, authReady]);

  const activeBags = user ? (assembledCloudBags.length > 0 || !seeding ? assembledCloudBags : previewBags) : previewBags;

  type LivePriceRecord = {
    retailPrice: number | null;
    marketValueUsed: number | null;
    marketValueSealed: number | null;
    retired: boolean | null;
    imageUrl?: string;
  };

  const [livePricesByKey, setLivePricesByKey] = useState<Record<string, LivePriceRecord>>({});
  const [livePricesLoading, setLivePricesLoading] = useState(false);
  const [livePricesUpdatedAt, setLivePricesUpdatedAt] = useState<string | null>(null);
  const requestedLiveKeysRef = useRef<Set<string>>(new Set());
  const inFlightLiveFetchesRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isOnline) return;
    if (!authReady) return;
    if (user && loadingCloud) return;
    if (baseSets.length === 0) return;

    const pending = baseSets.filter((s) => {
      const key = s.setNumber.trim().toUpperCase();
      return key.length > 0 && !requestedLiveKeysRef.current.has(key);
    });

    if (pending.length === 0) return;

    const pendingKeys = pending.map((s) => s.setNumber.trim().toUpperCase());
    for (const k of pendingKeys) {
      requestedLiveKeysRef.current.add(k);
    }

    const fetchBatch = async (
      targets: Array<{ setNumber: string; year: number }>,
      attempt = 0
    ) => {
      if (!isMountedRef.current || targets.length === 0) return;
      inFlightLiveFetchesRef.current += 1;
      setLivePricesLoading(true);
      let scheduledNext = false;
      try {
        const resp = await fetch('/api/live-prices', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sets: targets }),
        });
        if (!resp.ok || !isMountedRef.current) return;
        const data = await resp.json();
        if (!isMountedRef.current || !data || typeof data.prices !== 'object' || !data.prices) {
          return;
        }
        const incoming: Record<string, LivePriceRecord> = {};
        for (const [rawKey, entry] of Object.entries(
          data.prices as Record<string, LivePriceRecord>
        )) {
          if (entry && typeof entry === 'object') {
            incoming[rawKey.trim().toUpperCase()] = entry;
          }
        }
        if (Object.keys(incoming).length > 0) {
          setLivePricesByKey((prev) => ({ ...prev, ...incoming }));
        }
        if (typeof data.fetchedAt === 'string') {
          setLivePricesUpdatedAt(data.fetchedAt);
        }

        // If the server is still warming remaining Brickset year catalogs, progressively pull the rest
        if (data.complete === false && attempt < 20) {
          const remaining = targets.filter(
            (t) => !(t.setNumber.trim().toUpperCase() in incoming)
          );
          if (remaining.length > 0 && isMountedRef.current) {
            scheduledNext = true;
            window.setTimeout(() => {
              void fetchBatch(remaining, attempt + 1);
            }, 2500);
          }
        }
      } catch {
        // Keep stored prices gracefully if offline or live service unreachable
      } finally {
        inFlightLiveFetchesRef.current = Math.max(0, inFlightLiveFetchesRef.current - 1);
        if (isMountedRef.current && !scheduledNext && inFlightLiveFetchesRef.current === 0) {
          setLivePricesLoading(false);
        }
      }
    };

    void fetchBatch(pending.map((s) => ({ setNumber: s.setNumber, year: s.year })));
  }, [isOnline, authReady, user, loadingCloud, baseSets]);

  const activeSets = useMemo(() => {
    if (Object.keys(livePricesByKey).length === 0) return baseSets;
    return baseSets.map((s) => {
      const live = livePricesByKey[s.setNumber.trim().toUpperCase()];
      if (!live) return s;

      const retailPrice =
        live.retailPrice !== null && Number.isFinite(live.retailPrice) && live.retailPrice > 0
          ? live.retailPrice
          : s.retailPrice;
      const marketValueUsed =
        live.marketValueUsed !== null &&
        Number.isFinite(live.marketValueUsed) &&
        live.marketValueUsed > 0
          ? live.marketValueUsed
          : s.marketValueUsed;
      const marketValueSealed =
        live.marketValueSealed !== null &&
        Number.isFinite(live.marketValueSealed) &&
        live.marketValueSealed > 0
          ? live.marketValueSealed
          : s.marketValueSealed;
      const retired = typeof live.retired === 'boolean' ? live.retired : s.retired;
      const imageUrl = s.imageUrl || live.imageUrl || '';

      if (
        retailPrice === s.retailPrice &&
        marketValueUsed === s.marketValueUsed &&
        marketValueSealed === s.marketValueSealed &&
        retired === s.retired &&
        imageUrl === s.imageUrl
      ) {
        return s;
      }

      return {
        ...s,
        retailPrice,
        marketValueUsed,
        marketValueSealed,
        retired,
        imageUrl,
      };
    });
  }, [baseSets, livePricesByKey]);

  const activeWishlist: WishlistItem[] = useMemo(() => {
    if (user && cloudWishlist.length > 0) return cloudWishlist;
    if (
      (!isOnline || (user && loadingCloud)) &&
      offlineCache &&
      (!user || offlineCache.uid === user.uid) &&
      Array.isArray(offlineCache.wishlist)
    ) {
      return offlineCache.wishlist;
    }
    return cloudWishlist;
  }, [user, cloudWishlist, isOnline, loadingCloud, offlineCache]);

  const saveWishlistItem = useCallback(
    async (input: {
      setNumber: string;
      name: string;
      theme?: string;
      year?: number;
      partCount?: number;
      retailPrice?: number;
      priority?: WishlistPriority;
      notes?: string;
      imageUrl?: string;
      legoUrl?: string;
    }) => {
      const currentUser = await ensureSignedIn();
      if (!currentUser) return false;

      const cleanNum = cleanSetNumber(input.setNumber);
      if (!cleanNum) return false;

      const docId = makeSetDocId(currentUser.uid, cleanNum);
      const now = new Date().toISOString();
      const existing = cloudWishlist.find((w) => w.id === docId);

      const safeUrl = (u?: string) => {
        const s = (u || '').trim().slice(0, 500);
        return /^https?:\/\//i.test(s) ? s : '';
      };

      const priority: WishlistPriority =
        input.priority === 'must_have' || input.priority === 'high' || input.priority === 'nice_to_have'
          ? input.priority
          : 'high';

      const payload = {
        ownerId: currentUser.uid,
        setNumber: cleanNum,
        name: (input.name || `LEGO Set ${cleanNum}`).trim().slice(0, 160),
        theme: (input.theme || 'Other').trim().slice(0, 80) || 'Other',
        year: Math.max(1950, Math.min(2035, Math.round(Number(input.year) || new Date().getFullYear()))),
        partCount: Math.max(0, Math.min(500000, Math.round(Number(input.partCount) || 0))),
        retailPrice: Math.max(0, Math.min(1000000, Math.round((Number(input.retailPrice) || 0) * 100) / 100)),
        priority,
        notes: (input.notes || '').trim().slice(0, 400),
        imageUrl: safeUrl(input.imageUrl),
        legoUrl:
          safeUrl(input.legoUrl) ||
          `https://www.lego.com/en-us/product/${cleanNum.replace(/-\d+$/, '')}`,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };

      try {
        await setDoc(doc(db, 'wishlist_items', docId), payload);
        return true;
      } catch (err) {
        try {
          handleFirestoreError(err, existing ? OperationType.UPDATE : OperationType.CREATE, `wishlist_items/${docId}`);
        } catch (formatted) {
          setErrorMsg(formatted instanceof Error ? formatted.message : String(formatted));
        }
        return false;
      }
    },
    [cloudWishlist, ensureSignedIn]
  );

  const deleteWishlistItem = useCallback(
    async (item: WishlistItem) => {
      const currentUser = await ensureSignedIn();
      if (!currentUser) return false;
      const docId = item.id || makeSetDocId(currentUser.uid, item.setNumber);
      try {
        await deleteDoc(doc(db, 'wishlist_items', docId));
        return true;
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.DELETE, `wishlist_items/${docId}`);
        } catch (formatted) {
          setErrorMsg(formatted instanceof Error ? formatted.message : String(formatted));
        }
        return false;
      }
    },
    [ensureSignedIn]
  );

  const publishShareLink = useCallback(
    async (config: PublicShareConfig): Promise<string | null> => {
      const currentUser = await ensureSignedIn();
      if (!currentUser) return null;

      const shareId = activeShare?.shareId || generateShareToken();
      const now = new Date().toISOString();
      const summary = computePortfolioSummary(activeSets, 'used', 'hybrid');
      const round2 = (n: number) => Math.max(0, Math.round((Number(n) || 0) * 100) / 100);

      const sanitizedSets: SharedSetSummary[] = config.includeCollection
        ? activeSets.map((s) => {
            const base: SharedSetSummary = {
              setNumber: s.setNumber,
              name: s.name,
              theme: s.theme,
              year: s.year,
              partCount: s.partCount,
              quantity: Math.max(1, s.quantity || 1),
              retired: Boolean(s.retired),
              imageUrl: s.imageUrl || '',
              setUrl: s.setUrl || '',
            };
            if (config.showPrices) {
              base.retailPrice = round2(s.retailPrice);
              base.marketValueUsed = round2(s.marketValueUsed);
              base.marketValueSealed = round2(s.marketValueSealed);
            }
            return base;
          })
        : [];

      const sanitizedWishlist: SharedWishlistSummary[] = config.includeWishlist
        ? activeWishlist.map((w) => ({
            setNumber: w.setNumber,
            name: w.name,
            theme: w.theme,
            year: w.year,
            partCount: w.partCount,
            retailPrice: round2(w.retailPrice),
            priority: w.priority,
            notes: w.notes || '',
            imageUrl: w.imageUrl || '',
            legoUrl: w.legoUrl || '',
          }))
        : [];

      const setsJson = JSON.stringify(sanitizedSets);
      const wishlistJson = JSON.stringify(sanitizedWishlist);

      if (setsJson.length > 200000 || wishlistJson.length > 100000) {
        setErrorMsg('Collection snapshot exceeds maximum share size.');
        return null;
      }

      const payload: PublicShareDoc = {
        ownerId: currentUser.uid,
        shareId,
        title: (config.title || 'My LEGO Collection').trim().slice(0, 100) || 'My LEGO Collection',
        showPrices: Boolean(config.showPrices),
        includeCollection: Boolean(config.includeCollection),
        includeWishlist: Boolean(config.includeWishlist),
        totalSets: Math.max(0, Math.round(summary.totalSets)),
        totalPieces: Math.max(0, Math.round(summary.totalPieces)),
        totalValueUsed: config.showPrices ? round2(summary.totalValueUsed) : null,
        totalValueSealed: config.showPrices ? round2(summary.totalValueSealed) : null,
        setsJson,
        wishlistJson,
        createdAt: activeShare?.createdAt || now,
        updatedAt: now,
      };

      try {
        await setDoc(doc(db, 'public_shares', shareId), payload);
        return shareId;
      } catch (err) {
        try {
          handleFirestoreError(err, activeShare ? OperationType.UPDATE : OperationType.CREATE, `public_shares/${shareId}`);
        } catch (formatted) {
          setErrorMsg(formatted instanceof Error ? formatted.message : String(formatted));
        }
        return null;
      }
    },
    [activeShare, activeSets, activeWishlist, ensureSignedIn]
  );

  const revokeShareLink = useCallback(async (): Promise<boolean> => {
    const currentUser = await ensureSignedIn();
    if (!currentUser || !activeShare?.shareId) return false;
    try {
      await deleteDoc(doc(db, 'public_shares', activeShare.shareId));
      return true;
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `public_shares/${activeShare.shareId}`);
      } catch (formatted) {
        setErrorMsg(formatted instanceof Error ? formatted.message : String(formatted));
      }
      return false;
    }
  }, [activeShare, ensureSignedIn]);

  // Persist signed-in collection, snapshots & wishlist to localStorage for instant offline store-check mode
  const lastOfflineMirrorSigRef = useRef<string | null>(null);
  useEffect(() => {
    if (!user || loadingCloud || seeding || cloudSets.length === 0) return;
    if (activeSets.length === 0) return;

    const sig = `${user.uid}_${activeSets.length}_${cloudSnapshots.length}_${cloudWishlist.length}_${livePricesUpdatedAt || ''}_${activeSets
      .map((s) => `${s.setNumber}:${s.quantity}:${s.updatedAt || ''}:${s.marketValueUsed}`)
      .join('|')}`;
    if (lastOfflineMirrorSigRef.current === sig) return;
    lastOfflineMirrorSigRef.current = sig;

    const payload: OfflineVaultCache = {
      uid: user.uid,
      savedAt: new Date().toISOString(),
      sets: activeSets,
      snapshots: cloudSnapshots,
      wishlist: cloudWishlist,
    };
    writeOfflineVaultCache(payload);
    setOfflineCache(payload);
  }, [user, loadingCloud, seeding, cloudSets.length, activeSets, cloudSnapshots, cloudWishlist, livePricesUpdatedAt]);

  // Keep today's snapshot synced whenever signed-in collection & live prices settle
  useEffect(() => {
    if (!isOnline || !user || loadingCloud || seeding || livePricesLoading) return;
    if (activeSets.length === 0) return;

    const today = getTodaySnapshotDate();
    const summary = computePortfolioSummary(activeSets, 'used', 'hybrid');
    const round2 = (n: number) => Math.max(0, Math.round((Number(n) || 0) * 100) / 100);

    const nextUsed = round2(summary.totalValueUsed);
    const nextSealed = round2(summary.totalValueSealed);
    const nextRetail = round2(summary.totalRetail);
    const nextCost = round2(summary.totalCostBasis);
    const nextTotalSets = Math.max(0, Math.round(summary.totalSets));
    const nextUniqueSets = Math.max(0, Math.round(summary.uniqueSets));
    const nextTotalPieces = Math.max(0, Math.round(summary.totalPieces));

    const existingToday = cloudSnapshots.find((s) => s.date === today);
    const changed =
      !existingToday ||
      Math.abs(existingToday.totalValueUsed - nextUsed) >= 1 ||
      Math.abs(existingToday.totalValueSealed - nextSealed) >= 1 ||
      existingToday.totalSets !== nextTotalSets ||
      existingToday.uniqueSets !== nextUniqueSets;

    if (!changed) return;

    const sig = `${user.uid}_${today}_${nextUsed}_${nextSealed}_${nextTotalSets}_${nextUniqueSets}`;
    if (lastWrittenSnapshotSigRef.current === sig) return;
    lastWrittenSnapshotSigRef.current = sig;

    const now = new Date().toISOString();
    const docId = makeSnapshotDocId(user.uid, today);
    const payload = {
      ownerId: user.uid,
      date: today,
      totalValueUsed: nextUsed,
      totalValueSealed: nextSealed,
      totalRetail: nextRetail,
      totalCostBasis: nextCost,
      totalSets: nextTotalSets,
      uniqueSets: nextUniqueSets,
      totalPieces: nextTotalPieces,
      createdAt: existingToday?.createdAt || now,
      updatedAt: now,
    };

    setDoc(doc(db, 'portfolio_snapshots', docId), payload).catch(() => {
      // Non-fatal: nightly Cloud Scheduler job also captures the end-of-day snapshot
      lastWrittenSnapshotSigRef.current = null;
    });
  }, [isOnline, user, loadingCloud, seeding, livePricesLoading, activeSets, cloudSnapshots]);

  const activeSnapshots: PortfolioSnapshot[] = useMemo(() => {
    const today = getTodaySnapshotDate();
    const summary = computePortfolioSummary(activeSets, 'used', 'hybrid');
    const round2 = (n: number) => Math.max(0, Math.round((Number(n) || 0) * 100) / 100);

    const liveTodayPoint: PortfolioSnapshot = {
      id: `live_${today}`,
      date: today,
      totalValueUsed: round2(summary.totalValueUsed),
      totalValueSealed: round2(summary.totalValueSealed),
      totalRetail: round2(summary.totalRetail),
      totalCostBasis: round2(summary.totalCostBasis),
      totalSets: Math.round(summary.totalSets),
      uniqueSets: Math.round(summary.uniqueSets),
      totalPieces: Math.round(summary.totalPieces),
    };

    const cachedSnapshots =
      offlineCache && (!user || offlineCache.uid === user.uid) && Array.isArray(offlineCache.snapshots)
        ? offlineCache.snapshots
        : [];
    const effectiveSnapshots = cloudSnapshots.length > 0 ? cloudSnapshots : cachedSnapshots;

    if (!user && !usingOfflineCache) {
      return activeSets.length > 0 ? [liveTodayPoint] : [];
    }

    if (effectiveSnapshots.length === 0) {
      return activeSets.length > 0 ? [liveTodayPoint] : [];
    }

    const hasToday = effectiveSnapshots.some((s) => s.date === today);
    if (!hasToday && activeSets.length > 0) {
      return [...effectiveSnapshots, liveTodayPoint].sort((a, b) => a.date.localeCompare(b.date));
    }
    return effectiveSnapshots;
  }, [user, usingOfflineCache, cloudSnapshots, offlineCache, activeSets]);

  const precacheImagesForOffline = useCallback(async (): Promise<number> => {
    const urls = Array.from(
      new Set(
        activeSets
          .map((s) => (s.imageUrl || '').trim())
          .filter((u) => /^https?:\/\//i.test(u))
      )
    );
    if (urls.length === 0) return 0;

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.ready;
        const worker = navigator.serviceWorker.controller || reg.active;
        if (worker) {
          worker.postMessage({ type: 'PRECACHE_IMAGES', urls });
          return urls.length;
        }
      } catch {
        // Fall through if SW isn't active yet
      }
    }
    return 0;
  }, [activeSets]);

  return {
    user,
    authReady,
    isPreview: !user && !usingOfflineCache,
    isOnline,
    usingOfflineCache,
    offlineCachedAt: offlineCache?.savedAt || null,
    offlineCachedCount: offlineCache?.sets.length || 0,
    loadingCloud,
    seeding,
    livePricesLoading,
    livePricesUpdatedAt,
    errorMsg,
    authPopupError,
    sets: activeSets,
    bagLogs: activeBags,
    snapshots: activeSnapshots,
    wishlist: activeWishlist,
    activeShare,
    ensureSignedIn,
    handleSignOut,
    saveSet,
    deleteSet,
    createBagLog,
    addBagEntry,
    deleteBagEntry,
    saveWishlistItem,
    deleteWishlistItem,
    publishShareLink,
    revokeShareLink,
    reimportSpreadsheet,
    precacheImagesForOffline,
    clearError: () => setErrorMsg(null),
  };
}
