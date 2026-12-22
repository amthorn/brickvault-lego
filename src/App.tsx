import React, { useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  CalendarClock,
  ExternalLink,
  LayoutGrid,
  LogIn,
  Plus,
  QrCode,
  Settings,
  Sparkles,
  Vault,
  WifiOff,
  X,
} from 'lucide-react';
import { useBrickVault } from './hooks/useBrickVault';
import { useTheme } from './hooks/useTheme';
import { useMinifigVault } from './hooks/useMinifigVault';
import { getStandaloneUrl, isEmbeddedIframe } from './firebase';
import {
  CostBasisMode,
  LegoSet,
  ScanLookupResult,
  TabId,
  UpcomingLegoSet,
  ValuationMode,
  WishlistItem,
} from './types';
import { VaultView } from './components/VaultView';
import { SetsView } from './components/SetsView';
import { AnalyticsView } from './components/AnalyticsView';
import { ComingSoonView } from './components/ComingSoonView';
import { RepackView } from './components/RepackView';
import { SettingsView } from './components/SettingsView';
import { SetDetailSheet } from './components/SetDetailSheet';
import { SetFormSheet } from './components/SetFormSheet';
import { QrScannerSheet } from './components/QrScannerSheet';
import { ChrisCameo } from './components/ChrisCameo';
import { SharedShowcaseView } from './components/SharedShowcaseView';

function getInitialShareToken(): string | null {
  if (typeof window === 'undefined') return null;
  const token = new URLSearchParams(window.location.search).get('share');
  if (!token) return null;
  const clean = token.trim();
  return /^[A-Za-z0-9_-]{20,64}$/.test(clean) ? clean : null;
}

export function App() {
  const { themeMode, setThemeMode, isDark } = useTheme();
  const [shareToken] = useState<string | null>(() => getInitialShareToken());

  if (shareToken) {
    return (
      <SharedShowcaseView
        shareId={shareToken}
        isDark={isDark}
        onToggleDark={() => setThemeMode(isDark ? 'light' : 'dark')}
      />
    );
  }

  return (
    <AuthenticatedBrickVault
      themeMode={themeMode}
      setThemeMode={setThemeMode}
      isDark={isDark}
    />
  );
}

interface AuthenticatedBrickVaultProps {
  themeMode: ReturnType<typeof useTheme>['themeMode'];
  setThemeMode: ReturnType<typeof useTheme>['setThemeMode'];
  isDark: boolean;
}

function AuthenticatedBrickVault({
  themeMode,
  setThemeMode,
  isDark,
}: AuthenticatedBrickVaultProps) {
  const {
    user,
    isPreview,
    isOnline,
    offlineCachedAt,
    offlineCachedCount,
    seeding,
    livePricesLoading,
    errorMsg,
    authPopupError,
    sets,
    bagLogs,
    snapshots,
    wishlist,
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
    clearError,
  } = useBrickVault();

  const {
    minifigs,
    summary: minifigSummary,
    loading: minifigsLoading,
    complete: minifigsComplete,
    getMinifigsForSet,
    refreshMinifigs,
  } = useMinifigVault(sets, isOnline);

  const [activeTab, setActiveTab] = useState<TabId>('vault');
  const [valMode, setValMode] = useState<ValuationMode>('used');
  const [costMode, setCostMode] = useState<CostBasisMode>('hybrid');
  const [setsInitialFilter, setSetsInitialFilter] = useState<string>('all');
  const [selectedSet, setSelectedSet] = useState<LegoSet | null>(null);
  const [editingSet, setEditingSet] = useState<LegoSet | null | undefined>(undefined);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [pendingScan, setPendingScan] = useState<ScanLookupResult | null>(null);
  const [pendingUpcoming, setPendingUpcoming] = useState<UpcomingLegoSet | null>(null);
  const [pendingWishlistRemove, setPendingWishlistRemove] = useState<WishlistItem | null>(null);
  const [postSaveInsiders, setPostSaveInsiders] = useState<{
    url: string;
    setName: string;
  } | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [chrisRunId, setChrisRunId] = useState<number>(0);
  const [chrisActive, setChrisActive] = useState<boolean>(false);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((curr) => (curr === msg ? null : curr));
    }, 2800);
  };

  // Keep detail modal synchronized when live data updates
  const liveSelectedSet = selectedSet
    ? sets.find((s) => s.id === selectedSet.id || s.setNumber === selectedSet.setNumber) || selectedSet
    : null;

  const handleSignInClick = async () => {
    const signedIn = await ensureSignedIn();
    if (signedIn) {
      showToast(`Signed in as ${signedIn.email || 'Collector'}`);
    }
  };

  const handleSaveSet = async (
    data: Omit<LegoSet, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
    insidersUrl?: string | null
  ) => {
    const ok = await saveSet(data, existingId);
    if (ok) {
      showToast(existingId ? `Updated ${data.name}` : `Added ${data.name}`);
      if (pendingWishlistRemove) {
        void deleteWishlistItem(pendingWishlistRemove);
        setPendingWishlistRemove(null);
      }
      if (insidersUrl) {
        setPostSaveInsiders({ url: insidersUrl, setName: data.name });
      }
      setPendingScan(null);
      setPendingUpcoming(null);
    }
    return ok;
  };

  const handleIncrementDuplicateSet = async (
    existing: LegoSet,
    insidersUrl?: string | null
  ) => {
    const nextQty = Math.max(1, existing.quantity || 1) + 1;
    const ok = await saveSet({ ...existing, quantity: nextQty }, existing.id);
    if (ok) {
      showToast(`Increased ${existing.name} quantity to ${nextQty}`);
      if (insidersUrl) {
        setPostSaveInsiders({ url: insidersUrl, setName: existing.name });
      }
      setPendingScan(null);
      setPendingUpcoming(null);
    }
    return ok;
  };

  const handleScanResolved = (result: ScanLookupResult) => {
    setScannerOpen(false);
    setPendingUpcoming(null);
    setPendingWishlistRemove(null);

    const normalizeSetKey = (setNum: string) =>
      String(setNum || '')
        .trim()
        .toLowerCase()
        .replace(/-\d+$/, '');

    const scannedRaw = result.metadata?.setNumber || result.setNumber || '';
    const scannedKey = normalizeSetKey(scannedRaw);
    const existingSet = scannedKey
      ? sets.find((s) => normalizeSetKey(s.setNumber) === scannedKey)
      : undefined;

    if (existingSet) {
      setPendingScan(null);
      setEditingSet(undefined);
      setSelectedSet(existingSet);
      showToast(`Opened ${existingSet.name} from your vault`);
      return;
    }

    setPendingScan(result);
    setEditingSet(null);
  };

  const handleAddUpcomingToVault = (upcoming: UpcomingLegoSet) => {
    setPendingScan(null);
    setPendingWishlistRemove(null);
    setPendingUpcoming(upcoming);
    setEditingSet(null);
  };

  const handleMoveWishlistToVault = (upcoming: UpcomingLegoSet, item: WishlistItem) => {
    setPendingScan(null);
    setPendingWishlistRemove(item);
    setPendingUpcoming(upcoming);
    setEditingSet(null);
  };

  const handleToggleUpcomingWishlist = async (upcoming: UpcomingLegoSet) => {
    const base = upcoming.setNumber.trim().toLowerCase().replace(/-\d+$/, '');
    const existing = wishlist.find(
      (w) => w.setNumber.trim().toLowerCase().replace(/-\d+$/, '') === base
    );
    if (existing) {
      const ok = await deleteWishlistItem(existing);
      if (ok) showToast(`Removed ${upcoming.name} from Gift Wishlist`);
      return;
    }
    const releaseYear = Number(upcoming.releaseDate.slice(0, 4)) || new Date().getFullYear();
    const ok = await saveWishlistItem({
      setNumber: upcoming.setNumber.replace(/-\d+$/, ''),
      name: upcoming.name,
      theme: upcoming.theme,
      year: releaseYear,
      partCount: upcoming.partCount,
      retailPrice: upcoming.retailPrice,
      priority: 'high',
      notes: upcoming.notes || '',
      imageUrl: upcoming.imageUrl,
      legoUrl: upcoming.legoUrl,
    });
    if (ok) showToast(`Added ${upcoming.name} to Gift Wishlist`);
  };

  const handleQuickStorage = async (item: LegoSet, nextStorage: string) => {
    const ok = await saveSet({ ...item, storageMedium: nextStorage }, item.id);
    if (ok) {
      showToast(`Moved ${item.name} to ${nextStorage}`);
    }
  };

  const handleDeleteSet = async (item: LegoSet) => {
    const ok = await deleteSet(item);
    if (ok) {
      setSelectedSet(null);
      showToast(`Deleted ${item.name}`);
    }
  };

  const handleReimport = async () => {
    const count = await reimportSpreadsheet();
    if (count > 0) showToast(`Imported ${count} sets from spreadsheet`);
  };

  const showOpenInBrowser = Boolean(authPopupError) || isEmbeddedIframe();

  return (
    <div className="app-shell">
      {/* Top Frosted Bar */}
      <header className="top-bar">
        <div className="top-bar-inner">
          <div className="brand-lockup">
            <img src="/apple-touch-icon.png" alt="BrickVault" className="brand-icon" />
            <div>
              <div className="brand-title">BrickVault</div>
              <div className="brand-sub mono">
                {sets.length} SETS · {!isOnline ? 'OFFLINE · CACHED' : seeding ? 'IMPORTING...' : user ? 'SYNCED' : 'PREVIEW'}
              </div>
            </div>
          </div>

          <div className="top-actions">
            {user ? (
              <button
                type="button"
                className="auth-chip signed-in"
                onClick={() => setActiveTab('settings')}
              >
                {user.photoURL && <img src={user.photoURL} alt="" className="auth-avatar" />}
                <span>{isOnline ? 'Synced' : 'Cached'}</span>
              </button>
            ) : (
              <button type="button" className="auth-chip" onClick={handleSignInClick}>
                <LogIn size={14} />
                <span>Sign In</span>
              </button>
            )}
            <button
              id="scan-qr-btn"
              type="button"
              className="scan-btn-sm"
              aria-label="Scan LEGO QR or Barcode"
              onClick={() => setScannerOpen(true)}
            >
              <QrCode size={15} />
              <span className="scan-btn-label">Scan</span>
            </button>
            <button
              id="add-set-btn"
              type="button"
              className="add-btn-sm"
              onClick={() => {
                setPendingScan(null);
                setPendingUpcoming(null);
                setEditingSet(null);
              }}
            >
              <Plus size={15} /> Add
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="main-content">
        {!isOnline && (
          <div className="offline-banner" role="status">
            <WifiOff size={17} color="var(--brick-gold)" style={{ flexShrink: 0 }} />
            <div>
              <strong>Offline Store-Check Mode</strong> · Searching {sets.length} cached sets — scan a box or search any set # to check if you already own it.
            </div>
          </div>
        )}
        {postSaveInsiders && (
          <div className="insiders-card" style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                <Sparkles size={16} color="var(--brick-gold)" />
                <strong style={{ fontSize: 13.5 }}>Saved {postSaveInsiders.setName}!</strong>
              </div>
              <button
                type="button"
                aria-label="Dismiss Insiders banner"
                onClick={() => setPostSaveInsiders(null)}
                style={{ border: 'none', background: 'transparent', color: 'var(--ink-tertiary)', cursor: 'pointer', padding: 2 }}
              >
                <X size={16} />
              </button>
            </div>
            <a
              href={postSaveInsiders.url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary"
              style={{ textDecoration: 'none', width: '100%' }}
              onClick={() => setPostSaveInsiders(null)}
            >
              Open in LEGO to Claim 20 Insiders Points <ExternalLink size={15} />
            </a>
          </div>
        )}

        {isPreview && (
          <div className="sync-banner">
            <div className="sync-banner-copy">
              <Sparkles size={18} color="var(--brick-gold)" style={{ flexShrink: 0 }} />
              <span>
                <strong>92 sets ready.</strong> Sign in with Google to make this your synced personal vault.
              </span>
            </div>
            <button
              type="button"
              className="btn-primary"
              style={{ padding: '8px 13px', fontSize: 12.5 }}
              onClick={handleSignInClick}
            >
              Sign In
            </button>
          </div>
        )}

        {authPopupError && (
          <div className="alert-banner" role="alert">
            <div>
              Sign-in popup could not complete ({authPopupError}). If you are inside an embedded preview or popup blocker, open the app directly in your browser.
            </div>
            {showOpenInBrowser && (
              <a href={getStandaloneUrl()} target="_blank" rel="noopener noreferrer">
                Open in Browser to Sign In →
              </a>
            )}
          </div>
        )}

        {errorMsg && (
          <div className="alert-banner" role="alert">
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
              <strong>Sync Error</strong>
              <button
                type="button"
                onClick={clearError}
                style={{ border: 'none', background: 'none', color: 'inherit', fontWeight: 700, cursor: 'pointer' }}
              >
                Dismiss
              </button>
            </div>
            <div className="mono" style={{ fontSize: 11.5, wordBreak: 'break-word' }}>
              {errorMsg}
            </div>
          </div>
        )}

        {activeTab === 'vault' && (
          <VaultView
            sets={sets}
            valMode={valMode}
            setValMode={setValMode}
            costMode={costMode}
            onSelectSet={setSelectedSet}
            onGoToSets={(filter) => {
              setSetsInitialFilter(filter || 'all');
              setActiveTab('sets');
            }}
            onGoToAnalytics={() => setActiveTab('analytics')}
          />
        )}

        {activeTab === 'sets' && (
          <SetsView
            sets={sets}
            wishlist={wishlist}
            minifigs={minifigs}
            minifigSummary={minifigSummary}
            minifigsLoading={minifigsLoading}
            minifigsComplete={minifigsComplete}
            isOnline={isOnline}
            valMode={valMode}
            costMode={costMode}
            initialFilter={setsInitialFilter}
            onSelectSet={setSelectedSet}
            onRefreshMinifigs={refreshMinifigs}
            onSaveWishlistItem={saveWishlistItem}
            onDeleteWishlistItem={deleteWishlistItem}
            onMoveWishlistToVault={handleMoveWishlistToVault}
            onToast={showToast}
          />
        )}

        {activeTab === 'analytics' && (
          <AnalyticsView
            sets={sets}
            snapshots={snapshots}
            valMode={valMode}
            setValMode={setValMode}
            costMode={costMode}
            isDark={isDark}
            onSelectSet={setSelectedSet}
          />
        )}

        {activeTab === 'coming_soon' && (
          <ComingSoonView
            ownedSets={sets}
            wishlist={wishlist}
            onAddToVault={handleAddUpcomingToVault}
            onToggleWishlist={handleToggleUpcomingWishlist}
          />
        )}

        {activeTab === 'repack' && (
          <div>
            <button
              type="button"
              className="btn-secondary"
              style={{ marginBottom: 14, padding: '7px 12px', fontSize: 12.5 }}
              onClick={() => setActiveTab('settings')}
            >
              <ArrowLeft size={14} /> Back to Settings
            </button>
            <RepackView
              bagLogs={bagLogs}
              sets={sets}
              onCreateBagLog={createBagLog}
              onAddBagEntry={addBagEntry}
              onDeleteBagEntry={deleteBagEntry}
              onToast={showToast}
            />
          </div>
        )}

        {activeTab === 'settings' && (
          <SettingsView
            user={user}
            sets={sets}
            wishlistCount={wishlist.length}
            bagLogCount={bagLogs.length}
            activeShare={activeShare}
            valMode={valMode}
            setValMode={setValMode}
            costMode={costMode}
            setCostMode={setCostMode}
            themeMode={themeMode}
            setThemeMode={setThemeMode}
            isDark={isDark}
            isOnline={isOnline}
            offlineCachedAt={offlineCachedAt}
            offlineCachedCount={offlineCachedCount}
            seeding={seeding}
            onSayHiToChris={() => {
              setChrisRunId((n) => n + 1);
              setChrisActive(true);
            }}
            onOpenRepack={() => setActiveTab('repack')}
            onPrecacheImages={precacheImagesForOffline}
            onPublishShare={publishShareLink}
            onRevokeShare={revokeShareLink}
            onSignIn={handleSignInClick}
            onSignOut={async () => {
              await handleSignOut();
              showToast('Signed out');
            }}
            onReimport={handleReimport}
            onToast={showToast}
          />
        )}
      </main>

      {/* Bottom iOS Tab Bar */}
      <nav className="tab-bar" aria-label="Main navigation">
        <div className="tab-bar-inner">
          <button
            id="tab-vault"
            type="button"
            className={`tab-btn ${activeTab === 'vault' ? 'active' : ''}`}
            onClick={() => setActiveTab('vault')}
          >
            <Vault size={21} />
            <span>Vault</span>
          </button>
          <button
            id="tab-sets"
            type="button"
            className={`tab-btn ${activeTab === 'sets' ? 'active' : ''}`}
            onClick={() => {
              setSetsInitialFilter('all');
              setActiveTab('sets');
            }}
          >
            <LayoutGrid size={21} />
            <span>Sets</span>
          </button>
          <button
            id="tab-analytics"
            type="button"
            className={`tab-btn ${activeTab === 'analytics' ? 'active' : ''}`}
            onClick={() => setActiveTab('analytics')}
          >
            <BarChart3 size={21} />
            <span>Charts</span>
          </button>
          <button
            id="tab-coming-soon"
            type="button"
            className={`tab-btn ${activeTab === 'coming_soon' ? 'active' : ''}`}
            onClick={() => setActiveTab('coming_soon')}
          >
            <CalendarClock size={21} />
            <span>Coming Soon</span>
          </button>
          <button
            id="tab-settings"
            type="button"
            className={`tab-btn ${activeTab === 'settings' || activeTab === 'repack' ? 'active' : ''}`}
            onClick={() => setActiveTab('settings')}
          >
            <Settings size={21} />
            <span>Settings</span>
          </button>
        </div>
      </nav>

      {/* Set Detail Sheet */}
      {liveSelectedSet && editingSet === undefined && (
        <SetDetailSheet
          setItem={liveSelectedSet}
          minifigs={getMinifigsForSet(liveSelectedSet.setNumber)}
          valMode={valMode}
          costMode={costMode}
          livePricesLoading={livePricesLoading}
          onClose={() => setSelectedSet(null)}
          onEdit={(s) => setEditingSet(s)}
          onQuickStorageChange={handleQuickStorage}
          onDelete={handleDeleteSet}
        />
      )}

      {/* Add / Edit Set Sheet */}
      {editingSet !== undefined && (
        <SetFormSheet
          initial={editingSet}
          existingSets={sets}
          scanResult={pendingScan}
          upcomingPrefill={pendingUpcoming}
          onOpenScanner={() => setScannerOpen(true)}
          onClose={() => {
            setEditingSet(undefined);
            setPendingScan(null);
            setPendingUpcoming(null);
          }}
          onSave={handleSaveSet}
          onIncrementDuplicate={handleIncrementDuplicateSet}
        />
      )}

      {/* Live QR / Barcode Scanner Sheet */}
      {scannerOpen && (
        <QrScannerSheet
          onClose={() => setScannerOpen(false)}
          onResolved={handleScanResolved}
        />
      )}

      {/* Animated Chris Cameo */}
      {chrisActive && (
        <ChrisCameo
          key={chrisRunId}
          runId={chrisRunId}
          onDone={() => setChrisActive(false)}
        />
      )}

      {/* Toast Notification */}
      {toastMsg && (
        <div className="toast" role="status">
          {toastMsg}
        </div>
      )}
    </div>
  );
}

export default App;
