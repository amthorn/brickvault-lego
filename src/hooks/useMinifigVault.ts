import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LegoSet, MinifigVaultSummary, OwnedMinifig } from '../types';

const MINIFIG_CACHE_KEY = 'brickvault_minifig_cache_v1';

interface CachedMinifigPayload {
  sig: string;
  savedAt: string;
  minifigs: OwnedMinifig[];
  setMinifigs: Record<string, string[]>;
  summary: MinifigVaultSummary;
}

const EMPTY_SUMMARY: MinifigVaultSummary = {
  totalOwnedMinifigs: 0,
  uniqueMinifigs: 0,
  exclusiveMinifigs: 0,
  totalValueUsed: 0,
  totalValueNew: 0,
};

function readMinifigCache(): CachedMinifigPayload | null {
  try {
    const raw = window.localStorage.getItem(MINIFIG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedMinifigPayload;
    if (!parsed || !Array.isArray(parsed.minifigs)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeMinifigCache(payload: CachedMinifigPayload): void {
  try {
    window.localStorage.setItem(MINIFIG_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function useMinifigVault(sets: LegoSet[], isOnline: boolean) {
  const initialCache = useMemo(
    () => (typeof window !== 'undefined' ? readMinifigCache() : null),
    []
  );

  const [minifigs, setMinifigs] = useState<OwnedMinifig[]>(initialCache?.minifigs || []);
  const [minifigsBySet, setMinifigsBySet] = useState<Record<string, string[]>>(
    initialCache?.setMinifigs || {}
  );
  const [summary, setSummary] = useState<MinifigVaultSummary>(
    initialCache?.summary || EMPTY_SUMMARY
  );
  const [loading, setLoading] = useState(false);
  const [complete, setComplete] = useState(Boolean(initialCache));
  const [fetchedAt, setFetchedAt] = useState<string | null>(initialCache?.savedAt || null);

  const mountedRef = useRef(true);
  const lastFetchedSigRef = useRef<string | null>(initialCache?.sig || null);
  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
      }
    };
  }, []);

  const collectionSig = useMemo(
    () =>
      sets
        .map((s) => `${s.setNumber.trim().toUpperCase()}:${s.year}:${Math.max(1, s.quantity || 1)}`)
        .sort()
        .join('|'),
    [sets]
  );

  const fetchMinifigs = useCallback(
    async (force = false, attempt = 0) => {
      if (!isOnline || sets.length === 0) return;
      if (!force && attempt === 0 && lastFetchedSigRef.current === collectionSig && complete) {
        return;
      }

      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }

      setLoading(true);
      try {
        const resp = await fetch('/api/minifigs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sets: sets.map((s) => ({
              setNumber: s.setNumber,
              name: s.name,
              theme: s.theme,
              year: s.year,
              quantity: Math.max(1, s.quantity || 1),
            })),
          }),
        });
        if (!resp.ok || !mountedRef.current) return;
        const data = await resp.json();
        if (!mountedRef.current || !data || !Array.isArray(data.minifigs)) return;

        const nextMinifigs = data.minifigs as OwnedMinifig[];
        const nextSetMinifigs = (data.setMinifigs || {}) as Record<string, string[]>;
        const nextSummary: MinifigVaultSummary = {
          totalOwnedMinifigs: Number(data.totalOwnedMinifigs) || 0,
          uniqueMinifigs: Number(data.uniqueMinifigs) || 0,
          exclusiveMinifigs: Number(data.exclusiveMinifigs) || 0,
          totalValueUsed: Number(data.totalValueUsed) || 0,
          totalValueNew: Number(data.totalValueNew) || 0,
        };
        const isDone = data.complete !== false;
        const ts = typeof data.fetchedAt === 'string' ? data.fetchedAt : new Date().toISOString();

        setMinifigs(nextMinifigs);
        setMinifigsBySet(nextSetMinifigs);
        setSummary(nextSummary);
        setComplete(isDone);
        setFetchedAt(ts);

        if (isDone) {
          lastFetchedSigRef.current = collectionSig;
          writeMinifigCache({
            sig: collectionSig,
            savedAt: ts,
            minifigs: nextMinifigs,
            setMinifigs: nextSetMinifigs,
            summary: nextSummary,
          });
        } else if (attempt < 20 && mountedRef.current) {
          pollTimerRef.current = window.setTimeout(() => {
            void fetchMinifigs(true, attempt + 1);
          }, 2500);
        }
      } catch {
        // Keep cached minifig data gracefully if offline or transient error
      } finally {
        if (mountedRef.current) {
          setLoading(false);
        }
      }
    },
    [isOnline, sets, collectionSig, complete]
  );

  useEffect(() => {
    if (!isOnline || sets.length === 0) return;
    if (lastFetchedSigRef.current === collectionSig && complete && minifigs.length > 0) return;
    void fetchMinifigs(false, 0);
  }, [isOnline, sets.length, collectionSig, complete, minifigs.length, fetchMinifigs]);

  const minifigsById = useMemo(() => {
    const map: Record<string, OwnedMinifig> = {};
    for (const mf of minifigs) {
      map[mf.id] = mf;
    }
    return map;
  }, [minifigs]);

  const getMinifigsForSet = useCallback(
    (setNumber: string): OwnedMinifig[] => {
      const clean = setNumber.trim().toUpperCase();
      const base = clean.replace(/-\d+$/, '');
      const ids = minifigsBySet[clean] || minifigsBySet[`${base}-1`] || minifigsBySet[base] || [];
      return ids
        .map((id) => minifigsById[id])
        .filter((mf): mf is OwnedMinifig => Boolean(mf));
    },
    [minifigsBySet, minifigsById]
  );

  return {
    minifigs,
    summary,
    loading,
    complete,
    fetchedAt,
    getMinifigsForSet,
    refreshMinifigs: () => fetchMinifigs(true, 0),
  };
}
