export interface LegoSet {
  id: string;
  ownerId?: string;
  setNumber: string;
  name: string;
  year: number;
  partCount: number;
  theme: string;
  quantity: number;
  actuallyPaid: number | null;
  retailPrice: number;
  marketValueUsed: number;
  marketValueSealed: number;
  condition: string;
  storageMedium: string;
  purchaseDate: string;
  purchaseApproxDate: string;
  buildTime: string;
  buildMinutes: number | null;
  models: number | null;
  sections: number | null;
  steps: number | null;
  books: number | null;
  haveBox: boolean;
  repetitiveness: string;
  ageRating: string;
  retired: boolean;
  notes: string;
  imageUrl: string;
  setUrl: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface BagWeightEntry {
  id: string;
  ownerId?: string;
  setNumber: string;
  entryKey: string;
  bag: string;
  sortOrder: number;
  originalOz: number | null;
  bagOz: number | null;
  repackagedOz: number | null;
  startPage: string;
  note: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface BagLog {
  id: string;
  ownerId?: string;
  setNumber: string;
  setName: string;
  bucketWeightOz: number | null;
  targetWeightOz: number | null;
  entries: BagWeightEntry[];
  createdAt?: string;
  updatedAt?: string;
}

export interface ScanLookupResult {
  rawCode: string;
  scanType: 'lego_qr' | 'barcode' | 'set_number' | 'url' | 'unknown';
  insidersUrl: string | null;
  setNumber: string | null;
  metadata: {
    setNumber: string;
    name: string;
    year: number;
    theme: string;
    partCount: number;
    retailPrice?: number | null;
    marketValueUsed?: number | null;
    marketValueSealed?: number | null;
    ageRating?: string;
    retired?: boolean;
    imageUrl: string;
    setUrl: string;
  } | null;
}

export interface UpcomingLegoSet {
  setNumber: string;
  name: string;
  theme: string;
  releaseDate: string;
  insidersDate?: string;
  retailPrice: number;
  partCount: number;
  ageRating: string;
  minAge: number;
  status: 'pre_order' | 'insiders_early' | 'coming_soon';
  notes: string;
  imageUrl: string;
  legoUrl: string;
}

export interface PortfolioSnapshot {
  id: string;
  ownerId?: string;
  date: string; // YYYY-MM-DD
  totalValueUsed: number;
  totalValueSealed: number;
  totalRetail: number;
  totalCostBasis: number;
  totalSets: number;
  uniqueSets: number;
  totalPieces: number;
  createdAt?: string;
  updatedAt?: string;
}

export type WishlistPriority = 'must_have' | 'high' | 'nice_to_have';

export interface WishlistItem {
  id: string;
  ownerId?: string;
  setNumber: string;
  name: string;
  theme: string;
  year: number;
  partCount: number;
  retailPrice: number;
  priority: WishlistPriority;
  notes: string;
  imageUrl: string;
  legoUrl: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SharedSetSummary {
  setNumber: string;
  name: string;
  theme: string;
  year: number;
  partCount: number;
  quantity: number;
  retired: boolean;
  imageUrl: string;
  setUrl: string;
  retailPrice?: number;
  marketValueUsed?: number;
  marketValueSealed?: number;
}

export interface SharedWishlistSummary {
  setNumber: string;
  name: string;
  theme: string;
  year: number;
  partCount: number;
  retailPrice: number;
  priority: WishlistPriority;
  notes: string;
  imageUrl: string;
  legoUrl: string;
}

export interface PublicShareConfig {
  title: string;
  showPrices: boolean;
  includeCollection: boolean;
  includeWishlist: boolean;
}

export interface PublicShareDoc {
  shareId: string;
  ownerId: string;
  title: string;
  showPrices: boolean;
  includeCollection: boolean;
  includeWishlist: boolean;
  totalSets: number;
  totalPieces: number;
  totalValueUsed: number | null;
  totalValueSealed: number | null;
  setsJson: string;
  wishlistJson: string;
  createdAt: string;
  updatedAt: string;
}

export interface MinifigSetRef {
  setNumber: string;
  name: string;
  quantity: number;
}

export interface OwnedMinifig {
  id: string;
  name: string;
  characterName: string;
  theme: string;
  category: string;
  year: number | null;
  setCount: number;
  exclusive: boolean;
  ownedQty: number;
  priceUsed: number | null;
  priceNew: number | null;
  imageUrl: string;
  brickLinkUrl: string;
  bricksetUrl: string;
  sets: MinifigSetRef[];
}

export interface MinifigVaultSummary {
  totalOwnedMinifigs: number;
  uniqueMinifigs: number;
  exclusiveMinifigs: number;
  totalValueUsed: number;
  totalValueNew: number;
}

export type ValuationMode = 'used' | 'sealed';
export type CostBasisMode = 'hybrid' | 'paid_only' | 'retail';
export type ThemeMode = 'light' | 'dark' | 'system';
export type TabId = 'vault' | 'sets' | 'analytics' | 'coming_soon' | 'repack' | 'settings';

export type SortKey =
  | 'value_desc'
  | 'paid_desc'
  | 'roi_desc'
  | 'parts_desc'
  | 'year_desc'
  | 'date_desc'
  | 'cpp_asc'
  | 'name_asc';
