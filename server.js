import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.use(express.json());

let comingSoonSeed = [];
try {
  const raw = fs.readFileSync(path.join(__dirname, 'src', 'data', 'comingSoonSets.json'), 'utf8');
  comingSoonSeed = JSON.parse(raw);
} catch {
  comingSoonSeed = [];
}

const seedBySetNumber = new Map(comingSoonSeed.map((s) => [s.setNumber, s]));

const COMING_SOON_WINDOW_DAYS = 90;
const COMING_SOON_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
let comingSoonCache = null; // { windowStart, windowEnd, fetchedAt, data }
let comingSoonInFlight = null;

function formatUtcDate(d) {
  return d.toISOString().slice(0, 10);
}

function getRollingWindow(days = COMING_SOON_WINDOW_DAYS) {
  const now = new Date();
  const startDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const endDate = new Date(startDate.getTime() + days * 86400000);
  const windowStart = formatUtcDate(startDate);
  const windowEnd = formatUtcDate(endDate);
  const years = [];
  for (let y = startDate.getUTCFullYear(); y <= endDate.getUTCFullYear(); y++) {
    years.push(y);
  }
  return { windowStart, windowEnd, years };
}

function parseCsvLine(line) {
  const fields = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

function parseCsvRecords(csvText) {
  const cleaned = String(csvText || '').replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]);
  const records = [];
  for (let i = 1; i < lines.length; i++) {
    const values = parseCsvLine(lines[i]);
    if (values.length < 5) continue;
    const row = {};
    for (let j = 0; j < headers.length; j++) {
      row[headers[j]] = values[j] ?? '';
    }
    records.push(row);
  }
  return records;
}

function parseBricksetDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const datePart = s.split(' ')[0];
  // Brickset CSV uses DD/MM/YYYY
  const dmy = datePart.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  const ymd = datePart.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymd) return `${ymd[1]}-${ymd[2]}-${ymd[3]}`;
  return null;
}

function normalizeBricksetTheme(rawTheme, setName = '') {
  const t = String(rawTheme || '').trim();
  const map = {
    Botanicals: 'Botanical',
    'Marvel Super Heroes': 'Marvel',
    'DC Comics Super Heroes': 'DC',
    Ninjago: 'NINJAGO',
    'Creator 3-in-1': 'Creator 3-in-1',
    Editions: /\bF1\b/i.test(setName) ? 'Editions F1' : 'Editions',
  };
  return map[t] || t || 'Other';
}

async function fetchBricksetYearCsv(year) {
  const ua = 'BrickVault-Collector/1.0 (+https://brickvault-lego-240486710931.us-east1.run.app)';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const pageResp = await fetch(`https://brickset.com/sets/year-${year}`, {
      signal: controller.signal,
      headers: { 'User-Agent': ua, Accept: 'text/html' },
    });
    if (!pageResp.ok) throw new Error(`Brickset page HTTP ${pageResp.status}`);
    await pageResp.text();

    const setCookies =
      typeof pageResp.headers.getSetCookie === 'function'
        ? pageResp.headers.getSetCookie()
        : [pageResp.headers.get('set-cookie')].filter(Boolean);
    const cookieHeader = setCookies
      .map((c) => String(c).split(';')[0].trim())
      .filter(Boolean)
      .join('; ');

    const csvResp = await fetch('https://brickset.com/exportscripts/sets/list', {
      signal: controller.signal,
      headers: {
        'User-Agent': ua,
        Accept: 'text/csv,*/*',
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
    });
    if (!csvResp.ok) throw new Error(`Brickset CSV HTTP ${csvResp.status}`);
    const csvText = await csvResp.text();
    clearTimeout(timeout);
    return parseCsvRecords(csvText);
  } catch (err) {
    clearTimeout(timeout);
    throw err;
  }
}

async function scanLiveComingSoon(forceRefresh = false) {
  const { windowStart, windowEnd, years } = getRollingWindow(COMING_SOON_WINDOW_DAYS);

  if (
    !forceRefresh &&
    comingSoonCache &&
    comingSoonCache.windowStart === windowStart &&
    comingSoonCache.windowEnd === windowEnd &&
    Date.now() - comingSoonCache.fetchedAt < COMING_SOON_CACHE_TTL_MS
  ) {
    return comingSoonCache.data;
  }

  if (comingSoonInFlight) return comingSoonInFlight;

  comingSoonInFlight = (async () => {
    try {
      const settled = await Promise.allSettled(years.map((y) => fetchBricksetYearCsv(y)));
      const fulfilled = settled.filter((r) => r.status === 'fulfilled');
      if (fulfilled.length === 0) {
        const firstErr = settled.find((r) => r.status === 'rejected');
        throw firstErr?.reason || new Error('All Brickset year fetches failed');
      }
      const allRows = fulfilled.flatMap((r) => r.value);
      const seen = new Set();
      const liveSets = [];

      for (const row of allRows) {
        const number = String(row.Number || '').trim();
        const variant = String(row.Variant || '1').trim() || '1';
        if (!number) continue;

        const releaseDate = parseBricksetDate(row.LaunchDate);
        if (!releaseDate || releaseDate < windowStart || releaseDate > windowEnd) continue;

        const retailPrice = Number.parseFloat(row.USRetailPrice);
        const minAge = Number.parseInt(row.AgeMin, 10);
        if (!Number.isFinite(retailPrice) || retailPrice <= 50) continue;
        if (!Number.isFinite(minAge) || minAge < 12) continue;

        const setNumber = `${number}-${variant}`;
        if (seen.has(setNumber)) continue;
        seen.add(setNumber);

        const name = String(row.SetName || setNumber).trim();
        const theme = normalizeBricksetTheme(row.Theme, name);
        const partCount = Number.parseInt(row.Pieces, 10) || 0;
        const imageFilename = String(row.ImageFilename || '').trim();
        const availability = String(row.Availability || '').trim();
        const subtheme = String(row.Subtheme || '').trim();

        const seedMatch = seedBySetNumber.get(setNumber);
        const imageUrl = imageFilename
          ? `https://images.brickset.com/sets/images/${encodeURIComponent(imageFilename)}.jpg`
          : seedMatch?.imageUrl || '';

        const fallbackNoteParts = [];
        if (subtheme && subtheme.toLowerCase() !== theme.toLowerCase()) {
          fallbackNoteParts.push(subtheme);
        }
        if (availability) {
          fallbackNoteParts.push(availability);
        }

        liveSets.push({
          setNumber,
          name,
          theme,
          releaseDate: seedMatch?.releaseDate && seedMatch.releaseDate >= windowStart && seedMatch.releaseDate <= windowEnd
            ? seedMatch.releaseDate
            : releaseDate,
          ...(seedMatch?.insidersDate ? { insidersDate: seedMatch.insidersDate } : {}),
          retailPrice,
          partCount,
          ageRating: `${minAge}+`,
          minAge,
          status: seedMatch?.status || 'coming_soon',
          notes: seedMatch?.notes || (fallbackNoteParts.length ? `${fallbackNoteParts.join(' · ')}.` : ''),
          imageUrl,
          legoUrl: `https://www.lego.com/en-us/search?q=${encodeURIComponent(number)}`,
        });
      }

      liveSets.sort((a, b) => {
        if (a.releaseDate !== b.releaseDate) return a.releaseDate.localeCompare(b.releaseDate);
        return b.retailPrice - a.retailPrice;
      });

      const payload = {
        source: 'live',
        syncedAt: new Date().toISOString(),
        windowStart,
        windowEnd,
        windowDays: COMING_SOON_WINDOW_DAYS,
        yearsScanned: years,
        totalCatalogScanned: allRows.length,
        filters: { minPriceExclusive: 50, minAge: 12, days: COMING_SOON_WINDOW_DAYS },
        count: liveSets.length,
        sets: liveSets,
      };

      comingSoonCache = {
        windowStart,
        windowEnd,
        fetchedAt: Date.now(),
        data: payload,
      };
      return payload;
    } catch (err) {
      console.error('Live Brickset scan failed, falling back to cached/seed data:', err?.message || err);
      if (comingSoonCache?.data) {
        return { ...comingSoonCache.data, source: 'cached' };
      }
      const fallbackSets = comingSoonSeed
        .filter(
          (s) =>
            typeof s.releaseDate === 'string' &&
            s.releaseDate >= windowStart &&
            s.releaseDate <= windowEnd &&
            Number(s.retailPrice) > 50 &&
            Number(s.minAge) >= 12
        )
        .sort((a, b) => {
          if (a.releaseDate !== b.releaseDate) return a.releaseDate.localeCompare(b.releaseDate);
          return Number(b.retailPrice) - Number(a.retailPrice);
        });

      return {
        source: 'fallback',
        syncedAt: new Date().toISOString(),
        windowStart,
        windowEnd,
        windowDays: COMING_SOON_WINDOW_DAYS,
        yearsScanned: years,
        totalCatalogScanned: comingSoonSeed.length,
        filters: { minPriceExclusive: 50, minAge: 12, days: COMING_SOON_WINDOW_DAYS },
        count: fallbackSets.length,
        sets: fallbackSets,
      };
    } finally {
      comingSoonInFlight = null;
    }
  })();

  return comingSoonInFlight;
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'brickvault-lego' });
});

app.get('/api/coming-soon', async (req, res) => {
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  const payload = await scanLiveComingSoon(forceRefresh);
  res.setHeader('Cache-Control', 'no-cache');
  res.json(payload);
});

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseBricksetShortDate(raw) {
  // e.g. "31 Dec 16" or "04 Sep 23"
  const m = String(raw || '').trim().match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{2,4})$/);
  if (!m) return null;
  const months = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
    jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
  };
  const mo = months[m[2].toLowerCase()];
  if (mo === undefined) return null;
  let yr = Number(m[3]);
  if (yr < 100) yr += yr >= 70 ? 1900 : 2000;
  return new Date(Date.UTC(yr, mo, Number(m[1])));
}

async function searchBricksetSetNumber(query) {
  const clean = String(query || '').trim();
  if (!clean) return null;
  const ua = 'BrickVault-Collector/1.0 (+https://brickvault-lego-240486710931.us-east1.run.app)';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const resp = await fetch(`https://brickset.com/sets?query=${encodeURIComponent(clean)}`, {
      signal: controller.signal,
      headers: { 'User-Agent': ua, Accept: 'text/html' },
    });
    clearTimeout(timeout);
    if (!resp.ok) return null;
    const html = await resp.text();
    const match = html.match(/href="\/sets\/(\d{3,6}-\d+)\//i);
    return match ? match[1] : null;
  } catch {
    clearTimeout(timeout);
    return null;
  }
}

async function fetchBricksetSetMetadata(rawSetNum) {
  const clean = String(rawSetNum || '').trim();
  if (!/^[A-Za-z0-9-]{2,20}$/.test(clean)) return null;
  const normalized = clean.includes('-') ? clean : `${clean}-1`;

  const ua = 'BrickVault-Collector/1.0 (+https://brickvault-lego-240486710931.us-east1.run.app)';
  const fetchPage = async (setId) => {
    const url = `https://brickset.com/sets/${encodeURIComponent(setId)}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const resp = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': ua, Accept: 'text/html' },
      });
      clearTimeout(timeout);
      if (!resp.ok) return null;
      const html = await resp.text();

      const fields = {};
      const pairRx = /<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi;
      let m;
      while ((m = pairRx.exec(html)) !== null) {
        const key = decodeHtmlEntities(m[1].replace(/<[^>]+>/g, '')).toLowerCase();
        const val = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ' '));
        if (key && val && !(key in fields)) {
          fields[key] = val;
        }
      }

      if (!fields.number || !fields.name) return null;

      const ogImage =
        html.match(/<meta\s+property="og:image"\s+content="([^"]+)"/i)?.[1] || '';

      const setNumber = fields.number;
      const name = fields.name;
      const theme = normalizeBricksetTheme(fields.theme || 'Other', name);
      const yearMatch = String(fields['year released'] || '').match(/\b(19\d{2}|20\d{2})\b/);
      const year = yearMatch ? Number(yearMatch[1]) : new Date().getFullYear();

      const piecesMatch = String(fields.pieces || '').match(/(\d[\d,]*)/);
      const partCount = piecesMatch ? Number(piecesMatch[1].replace(/,/g, '')) : 0;

      const rrpMatch = String(fields.rrp || '').match(/\$([\d,]+(?:\.\d{1,2})?)/);
      const retailPrice = rrpMatch ? Number(rrpMatch[1].replace(/,/g, '')) : null;

      const currentVal = String(fields['current value'] || '');
      const newValMatch = currentVal.match(/New:\s*~?\$([\d,]+(?:\.\d{1,2})?)/i);
      const usedValMatch = currentVal.match(/Used:\s*~?\$([\d,]+(?:\.\d{1,2})?)/i);
      const marketValueSealed = newValMatch ? Number(newValMatch[1].replace(/,/g, '')) : null;
      const marketValueUsed = usedValMatch ? Number(usedValMatch[1].replace(/,/g, '')) : null;

      const ageRating = fields['age range'] ? fields['age range'].trim() : '';

      let retired = false;
      const launchExit = String(fields['launch/exit'] || '');
      const exitMatch = launchExit.match(/-\s*(\d{1,2}\s+[A-Za-z]{3}\s+\d{2,4})/);
      if (exitMatch) {
        const exitDate = parseBricksetShortDate(exitMatch[1]);
        if (exitDate && exitDate.getTime() < Date.now()) {
          retired = true;
        }
      }

      return {
        setNumber,
        name,
        year,
        theme,
        partCount,
        retailPrice,
        marketValueUsed,
        marketValueSealed,
        ageRating,
        retired,
        imageUrl: ogImage,
        setUrl: `https://brickset.com/sets/${encodeURIComponent(setNumber)}`,
      };
    } catch {
      clearTimeout(timeout);
      return null;
    }
  };

  let meta = await fetchPage(normalized);
  if (!meta && !clean.includes('-')) {
    const matchedId = await searchBricksetSetNumber(clean);
    if (matchedId && matchedId !== normalized) {
      meta = await fetchPage(matchedId);
    }
  }
  if (meta) return meta;

  // Fallback to local upcoming/seed catalog if Brickset is unreachable
  const seedMatch = seedBySetNumber.get(normalized);
  if (seedMatch) {
    return {
      setNumber: seedMatch.setNumber,
      name: seedMatch.name,
      year: Number(String(seedMatch.releaseDate || '').slice(0, 4)) || new Date().getFullYear(),
      theme: seedMatch.theme,
      partCount: seedMatch.partCount || 0,
      retailPrice: seedMatch.retailPrice ?? null,
      marketValueUsed: null,
      marketValueSealed: seedMatch.retailPrice ?? null,
      ageRating: seedMatch.ageRating || '',
      retired: false,
      imageUrl: seedMatch.imageUrl || '',
      setUrl: seedMatch.legoUrl || `https://brickset.com/sets/${encodeURIComponent(normalized)}`,
    };
  }

  return null;
}

function isAllowedLegoHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return h === 'lego.com' || h.endsWith('.lego.com');
}

function normalizeExtractedSetNum(raw) {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d{3,7})(-\d+)?$/);
  if (!m) return null;
  const base = m[1].replace(/^0+/, '');
  if (!base || base.length < 3) return null;
  return m[2] ? `${base}${m[2]}` : base;
}

function extractSetNumberFromUrl(rawUrl, depth = 0) {
  if (depth > 2) return null;
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    const host = parsed.hostname.toLowerCase();
    let pathname = parsed.pathname;
    try {
      pathname = decodeURIComponent(pathname);
    } catch {
      // keep raw pathname
    }

    // Check nested URL inside query params like https://www.lego.com/scan?id=HTTPS%3A%2F%2FLEGO.COM%2FGO%2F38%2F0010343%2F...
    for (const key of ['id', 'url', 'redirect', 'target']) {
      const val = parsed.searchParams.get(key);
      if (val && /^https?:\/\//i.test(val.trim())) {
        const nested = extractSetNumberFromUrl(val.trim(), depth + 1);
        if (nested) return nested;
      }
    }

    // 1. Official LEGO instruction booklet / Insiders QR format:
    //    https://lego.com/GO/38/0010343/6555769/D9SRLR9DQRHV57SHP
    //    https://lego.com/go/38/4002025/6544047/NW9SRWTNNMXSHW9SH
    //    https://lego.com/GO/38/40230/0000000
    if (isAllowedLegoHost(host)) {
      const goMatch = pathname.match(/^\/go\/\d+\/(\d{4,7})(?:\/|$)/i);
      if (goMatch) {
        const num = normalizeExtractedSetNum(goMatch[1]);
        if (num) return num;
      }

      // LEGO DBIX redirect target:
      //    https://redirect.prod.dbix.i.lego.com/0010343/6555769/D9SRLR9DQRHV57SHP
      if (host.includes('dbix') || host.startsWith('redirect.')) {
        const dbixMatch = pathname.match(/^\/(\d{4,7})(?:\/|$)/);
        if (dbixMatch) {
          const num = normalizeExtractedSetNum(dbixMatch[1]);
          if (num) return num;
        }
      }
    }

    // 2. Explicit LEGO / Brickset / Rebrickable / BrickLink URL path patterns
    const pathPatterns = [
      /\/product\/[a-z0-9-]+-(\d{4,7})(?:-\d+)?(?:\/|$)/i,
      /\/building-?instructions\/(\d{4,7})(?:-\d+)?(?:\/|$)/i,
      /\/sets\/(\d{3,7}(?:-\d+)?)(?:\/|$)/i,
      /\/bi\/(\d{4,6})(?:-\d+)?(?:\/|$)/i,
    ];
    for (const rx of pathPatterns) {
      const m = pathname.match(rx);
      if (m && m[1]) {
        const num = normalizeExtractedSetNum(m[1]);
        if (num) return num;
      }
    }

    // 3. Explicit query parameters (e.g. ?set=10343, ?productId=10343, BrickLink ?S=10343-1)
    for (const key of ['set', 'setNumber', 'set_num', 'productId', 'product', 'item', 'S', 's']) {
      const val = parsed.searchParams.get(key);
      if (val) {
        const num = normalizeExtractedSetNum(val);
        if (num) return num;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function extractSetNumberFromText(text) {
  const s = String(text || '');
  // Only match structured references or short product titles — never run on raw HTML bodies
  const patterns = [
    /(?:product\/[a-z0-9-]+-|building-?instructions\/|sets\/|set=|productId=|item=|\/bi\/)(\d{4,6})(?:-\d)?(?!\d)/i,
    /\bLEGO[^0-9]{0,24}#?(\d{4,6})(?!\d)\b/i,
    /\b(10\d{3}|11\d{3}|21\d{3}|31\d{3}|40\d{3}|41\d{3}|42\d{3}|43\d{3}|60\d{3}|71\d{3}|72\d{3}|75\d{3}|76\d{3}|77\d{3}|92\d{3})(?!\d)\b/,
  ];
  for (const rx of patterns) {
    const m = s.match(rx);
    if (m && m[1]) return normalizeExtractedSetNum(m[1]);
  }
  return null;
}

async function resolveLegoRedirectSetNumber(initialUrl) {
  let currentUrl = initialUrl;
  const maxHops = 5;
  for (let hop = 0; hop < maxHops; hop++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    try {
      const resp = await fetch(currentUrl, {
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15',
          Accept: 'text/html,application/xhtml+xml',
        },
      });
      clearTimeout(timeout);

      const location = resp.headers.get('location');
      if (resp.status >= 300 && resp.status < 400 && location) {
        const nextUrl = new URL(location, currentUrl).toString();
        const fromNext = extractSetNumberFromUrl(nextUrl);
        if (fromNext) return fromNext;
        // Only follow redirects within lego.com
        if (!isAllowedLegoHost(new URL(nextUrl).hostname)) return null;
        currentUrl = nextUrl;
        continue;
      }

      if (resp.ok) {
        const html = (await resp.text()).slice(0, 60000);
        const canonical = html.match(/<link[^>]+rel="canonical"[^>]+href="([^"]+)"/i)?.[1] || '';
        const ogUrl = html.match(/<meta[^>]+property="og:url"[^>]+content="([^"]+)"/i)?.[1] || '';
        const ogTitle = html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i)?.[1] || '';
        const title = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || '';
        return (
          extractSetNumberFromUrl(canonical) ||
          extractSetNumberFromUrl(ogUrl) ||
          extractSetNumberFromText(ogTitle) ||
          extractSetNumberFromText(title) ||
          null
        );
      }
      return null;
    } catch {
      clearTimeout(timeout);
      return null;
    }
  }
  return null;
}

/**
 * Lookup LEGO set metadata by set number.
 */
app.get('/api/lookup-set/:setNum', async (req, res) => {
  const raw = String(req.params.setNum || '').trim();
  if (!/^[A-Za-z0-9-]{2,20}$/.test(raw)) {
    return res.status(400).json({ error: 'Invalid set number format' });
  }
  const meta = await fetchBricksetSetMetadata(raw);
  if (!meta) {
    const normalized = raw.includes('-') ? raw : `${raw}-1`;
    return res.status(404).json({ error: 'Set not found online', setNumber: normalized });
  }
  return res.json(meta);
});

const LIVE_PRICE_CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const yearPriceCache = new Map(); // year -> { fetchedAt, bySetNumber: Map<string, PriceEntry> }
const yearQueue = []; // prioritized years waiting to be fetched
const yearQueuedSet = new Set();
const yearListeners = new Set(); // callbacks notified whenever a year finishes
let yearWorkerRunning = false;
let lastBricksetReqAt = 0;

const singleSetPriceCache = new Map(); // normalizedSetNum -> { fetchedAt, entry }
const singleSetPriceInFlight = new Map(); // normalizedSetNum -> Promise<PriceEntry | null>

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parsePositivePrice(raw) {
  const n = Number.parseFloat(String(raw ?? '').replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100) / 100;
}

function isYearFresh(year) {
  const cached = yearPriceCache.get(year);
  return Boolean(cached && Date.now() - cached.fetchedAt < LIVE_PRICE_CACHE_TTL_MS);
}

async function politeBricksetFetch(url, headers, timeoutMs = 12000) {
  const minGapMs = 1100;
  const elapsed = Date.now() - lastBricksetReqAt;
  if (elapsed < minGapMs) {
    await sleep(minGapMs - elapsed);
  }
  lastBricksetReqAt = Date.now();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { signal: controller.signal, headers });
    clearTimeout(timeout);
    return resp;
  } catch (err) {
    clearTimeout(timeout);
    throw err;
  }
}

async function fetchYearPriceMapWithRetry(year) {
  const ua = 'BrickVault-Collector/1.0 (+https://brickvault-lego-240486710931.us-east1.run.app)';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const pageResp = await politeBricksetFetch(`https://brickset.com/sets/year-${year}`, {
        'User-Agent': ua,
        Accept: 'text/html',
      });
      if (pageResp.status === 429) {
        await sleep(4500 * (attempt + 1));
        continue;
      }
      if (!pageResp.ok) throw new Error(`Brickset page HTTP ${pageResp.status}`);
      await pageResp.text();

      const setCookies =
        typeof pageResp.headers.getSetCookie === 'function'
          ? pageResp.headers.getSetCookie()
          : [pageResp.headers.get('set-cookie')].filter(Boolean);
      const cookieHeader = setCookies
        .map((c) => String(c).split(';')[0].trim())
        .filter(Boolean)
        .join('; ');

      const csvResp = await politeBricksetFetch('https://brickset.com/exportscripts/sets/list', {
        'User-Agent': ua,
        Accept: 'text/csv,*/*',
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      });
      if (csvResp.status === 429) {
        await sleep(4500 * (attempt + 1));
        continue;
      }
      if (!csvResp.ok) throw new Error(`Brickset CSV HTTP ${csvResp.status}`);

      const csvText = await csvResp.text();
      const rows = parseCsvRecords(csvText);
      const todayUtc = formatUtcDate(new Date());
      const bySetNumber = new Map();

      for (const row of rows) {
        const number = String(row.Number || '').trim();
        const variant = String(row.Variant || '1').trim() || '1';
        if (!number) continue;

        const fullNum = `${number}-${variant}`;
        const retailPrice = parsePositivePrice(row.USRetailPrice);
        const marketValueSealed = parsePositivePrice(row.BrickLinkSoldPriceNew);
        const marketValueUsed = parsePositivePrice(row.BrickLinkSoldPriceUsed);
        const exitDate = parseBricksetDate(row.ExitDate);
        const retired = exitDate ? exitDate < todayUtc : null;
        const imageFilename = String(row.ImageFilename || '').trim();
        const imageUrl = imageFilename
          ? `https://images.brickset.com/sets/images/${encodeURIComponent(imageFilename)}.jpg`
          : '';

        const entry = {
          setNumber: fullNum,
          retailPrice,
          marketValueUsed,
          marketValueSealed,
          retired,
          imageUrl,
        };

        bySetNumber.set(fullNum.toUpperCase(), entry);
        if (variant === '1' && !bySetNumber.has(number.toUpperCase())) {
          bySetNumber.set(number.toUpperCase(), entry);
        }
      }

      yearPriceCache.set(year, { fetchedAt: Date.now(), bySetNumber });
      return bySetNumber;
    } catch (err) {
      if (attempt === 2) {
        console.error(`Live price year CSV fetch failed for ${year}:`, err?.message || err);
      } else {
        await sleep(2500 * (attempt + 1));
      }
    }
  }
  return null;
}

function notifyYearListeners() {
  for (const fn of Array.from(yearListeners)) {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  }
}

async function runYearQueueWorker() {
  if (yearWorkerRunning) return;
  yearWorkerRunning = true;
  try {
    while (yearQueue.length > 0) {
      const year = yearQueue.shift();
      if (!isYearFresh(year)) {
        await fetchYearPriceMapWithRetry(year);
      }
      yearQueuedSet.delete(year);
      notifyYearListeners();
    }
  } finally {
    yearWorkerRunning = false;
  }
}

function enqueueYearsForLivePrices(years) {
  let added = false;
  for (const y of years) {
    if (!Number.isInteger(y) || y < 1950 || y > 2035) continue;
    if (isYearFresh(y) || yearQueuedSet.has(y)) continue;
    yearQueuedSet.add(y);
    yearQueue.push(y);
    added = true;
  }
  if (added || (yearQueue.length > 0 && !yearWorkerRunning)) {
    void runYearQueueWorker();
  }
}

function waitForYearProgress(years, maxWaitMs) {
  return new Promise((resolve) => {
    const allDone = () => years.every((y) => isYearFresh(y) || !yearQueuedSet.has(y));
    if (allDone()) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      yearListeners.delete(onTick);
      resolve();
    }, maxWaitMs);

    const onTick = () => {
      if (allDone()) {
        clearTimeout(timer);
        yearListeners.delete(onTick);
        resolve();
      }
    };
    yearListeners.add(onTick);
  });
}

async function getCachedSingleSetPrice(rawSetNum) {
  const clean = String(rawSetNum || '').trim();
  if (!/^[A-Za-z0-9-]{2,20}$/.test(clean)) return null;
  const key = (clean.includes('-') ? clean : `${clean}-1`).toUpperCase();

  const cached = singleSetPriceCache.get(key);
  if (cached && Date.now() - cached.fetchedAt < LIVE_PRICE_CACHE_TTL_MS) {
    return cached.entry;
  }

  if (singleSetPriceInFlight.has(key)) {
    return singleSetPriceInFlight.get(key);
  }

  const promise = (async () => {
    try {
      const meta = await fetchBricksetSetMetadata(clean);
      const entry = meta
        ? {
            setNumber: meta.setNumber,
            retailPrice: parsePositivePrice(meta.retailPrice),
            marketValueUsed: parsePositivePrice(meta.marketValueUsed),
            marketValueSealed: parsePositivePrice(meta.marketValueSealed),
            retired: typeof meta.retired === 'boolean' ? meta.retired : null,
            imageUrl: meta.imageUrl || '',
          }
        : null;
      singleSetPriceCache.set(key, { fetchedAt: Date.now(), entry });
      return entry;
    } catch {
      return cached ? cached.entry : null;
    } finally {
      singleSetPriceInFlight.delete(key);
    }
  })();

  singleSetPriceInFlight.set(key, promise);
  return promise;
}

/**
 * Batch live pricing lookup for a user's LEGO collection on app load.
 * Uses a polite rate-limited Brickset year-catalog queue with 12-hour caching.
 * Returns cached prices immediately and signals `complete: false` while remaining years warm.
 */
app.post('/api/live-prices', async (req, res) => {
  const rawList = Array.isArray(req.body?.sets) ? req.body.sets : [];
  if (rawList.length === 0) {
    return res.json({ fetchedAt: new Date().toISOString(), complete: true, matched: 0, pendingYears: 0, prices: {} });
  }

  const requested = [];
  const seenKeys = new Set();
  const yearCounts = new Map();

  for (const item of rawList.slice(0, 500)) {
    const rawNum =
      typeof item === 'string'
        ? item.trim()
        : String(item?.setNumber || '').trim();
    if (!/^[A-Za-z0-9-]{2,20}$/.test(rawNum)) continue;
    const normKey = rawNum.toUpperCase();
    if (seenKeys.has(normKey)) continue;
    seenKeys.add(normKey);

    const yr = typeof item === 'object' && item !== null ? Number(item.year) : NaN;
    const validYear = Number.isInteger(yr) && yr >= 1950 && yr <= 2035 ? yr : null;
    if (validYear) {
      yearCounts.set(validYear, (yearCounts.get(validYear) || 0) + 1);
    }

    requested.push({ rawNum, normKey, year: validYear });
  }

  // Prioritize years that cover the most sets in the user's collection first
  const prioritizedYears = Array.from(yearCounts.entries())
    .sort((a, b) => b[1] - a[1] || b[0] - a[0])
    .map(([y]) => y);

  const uncachedYears = prioritizedYears.filter((y) => !isYearFresh(y));
  if (uncachedYears.length > 0) {
    enqueueYearsForLivePrices(uncachedYears);
    // Wait briefly so fast/small requests finish on the first call, while large cold starts return progressively
    await waitForYearProgress(uncachedYears, 4500);
  }

  const prices = {};
  const missingAfterCachedYears = [];

  for (const item of requested) {
    const withVariant = item.normKey.includes('-') ? item.normKey : `${item.normKey}-1`;
    let entry = null;

    if (item.year && yearPriceCache.has(item.year)) {
      const ym = yearPriceCache.get(item.year).bySetNumber;
      entry = ym.get(item.normKey) || ym.get(withVariant) || null;
    }
    if (!entry) {
      for (const cached of yearPriceCache.values()) {
        const hit = cached.bySetNumber.get(item.normKey) || cached.bySetNumber.get(withVariant);
        if (hit) {
          entry = hit;
          break;
        }
      }
    }

    if (entry) {
      prices[item.rawNum] = entry;
    } else if (!item.year || isYearFresh(item.year)) {
      missingAfterCachedYears.push(item);
    }
  }

  const pendingYears = prioritizedYears.filter((y) => !isYearFresh(y) && yearQueuedSet.has(y)).length;

  // For sets whose release year wasn't matched (or had no year), do a small polite fallback once years are done
  if (pendingYears === 0 && missingAfterCachedYears.length > 0 && missingAfterCachedYears.length <= 5) {
    for (const item of missingAfterCachedYears) {
      const entry = await getCachedSingleSetPrice(item.rawNum);
      if (entry) {
        prices[item.rawNum] = entry;
      }
    }
  }

  res.setHeader('Cache-Control', 'no-cache');
  return res.json({
    fetchedAt: new Date().toISOString(),
    complete: pendingYears === 0,
    matched: Object.keys(prices).length,
    pendingYears,
    prices,
  });
});

/**
 * Resolve a scanned LEGO instruction manual QR code URL, box UPC/EAN barcode, or set number.
 * Preserves any scanned official LEGO URL as insidersUrl for 1-tap Insiders points registration.
 */
app.post('/api/resolve-scan', async (req, res) => {
  const rawCode = String(req.body?.code || '').trim();
  if (!rawCode || rawCode.length > 1000) {
    return res.status(400).json({ error: 'Invalid scan payload' });
  }

  let detectedSetNum = null;
  let insidersUrl = null;
  let scanType = 'unknown';

  // Case 1: Official LEGO QR code URL
  if (/^https?:\/\//i.test(rawCode)) {
    try {
      const parsed = new URL(rawCode);
      if (isAllowedLegoHost(parsed.hostname)) {
        scanType = 'lego_qr';
        insidersUrl = rawCode;
        detectedSetNum = extractSetNumberFromUrl(rawCode);

        // Follow LEGO QR short-link redirects hop-by-hop if the URL didn't directly encode the set number
        if (!detectedSetNum) {
          detectedSetNum = await resolveLegoRedirectSetNumber(rawCode);
        }
      } else {
        // Non-LEGO URL (e.g. Rebrickable/Brickset/BrickLink QR)
        scanType = 'url';
        detectedSetNum = extractSetNumberFromUrl(rawCode);
      }
    } catch {
      // Malformed URL — fall through
    }
  }

  // Case 2: Box UPC/EAN barcode (8-14 digits) — check Brickset directly first, then upcitemdb
  if (!detectedSetNum && /^\d{8,14}$/.test(rawCode)) {
    scanType = 'barcode';
    detectedSetNum = await searchBricksetSetNumber(rawCode);
    if (!detectedSetNum) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      try {
        const resp = await fetch(
          `https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(rawCode)}`,
          {
            signal: controller.signal,
            headers: { 'User-Agent': 'BrickVault-Collector/1.0' },
          }
        );
        clearTimeout(timeout);
        if (resp.ok) {
          const json = await resp.json();
          const item = Array.isArray(json?.items) ? json.items[0] : null;
          if (item) {
            const combined = `${item.title || ''} ${item.model || ''} ${item.description || ''}`;
            detectedSetNum = extractSetNumberFromText(combined);
          }
        }
      } catch {
        clearTimeout(timeout);
      }
    }
  }

  // Case 3: Direct set number (e.g. 10318 or 10318-1)
  if (!detectedSetNum && /^\d{4,6}(-\d)?$/.test(rawCode)) {
    scanType = 'set_number';
    detectedSetNum = rawCode;
  }

  let metadata = null;
  if (detectedSetNum) {
    metadata = await fetchBricksetSetMetadata(detectedSetNum);
  }

  return res.json({
    rawCode,
    scanType,
    insidersUrl,
    setNumber: metadata?.setNumber || (detectedSetNum ? (detectedSetNum.includes('-') ? detectedSetNum : `${detectedSetNum}-1`) : null),
    metadata,
  });
});

const distDir = path.join(__dirname, 'dist');
app.use(
  '/assets',
  express.static(path.join(distDir, 'assets'), { maxAge: '1y', immutable: true })
);
app.use(
  express.static(distDir, {
    index: false,
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    },
  })
);

app.get('*', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.sendFile(path.join(distDir, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`BrickVault listening at http://localhost:${PORT}`);
});
