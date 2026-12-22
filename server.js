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
        const minifigCount = Number.parseInt(row.Minifigs, 10) || 0;
        const rawMinifigNumbers = String(row.MinifigNumbers || '')
          .split(',')
          .map((id) => id.trim().toLowerCase())
          .filter((id) => /^[a-z0-9_-]{2,24}$/.test(id));
        const minifigNumbers = Array.from(new Set(rawMinifigNumbers));

        const entry = {
          setNumber: fullNum,
          retailPrice,
          marketValueUsed,
          marketValueSealed,
          retired,
          imageUrl,
          minifigCount,
          minifigNumbers,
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

// ============================================================================
// Minifigure Vault & Value Tracker (Brickset Global Minifig CSV + Year Sets)
// ============================================================================
const MINIFIG_CATALOG_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
let minifigCatalogCache = null; // { fetchedAt: number, byId: Map<string, object> }
let minifigCatalogInFlight = null;

async function getMinifigCatalog() {
  if (minifigCatalogCache && Date.now() - minifigCatalogCache.fetchedAt < MINIFIG_CATALOG_TTL_MS) {
    return minifigCatalogCache.byId;
  }
  if (minifigCatalogInFlight) return minifigCatalogInFlight;

  minifigCatalogInFlight = (async () => {
    const ua = 'BrickVault-Collector/1.0 (+https://brickvault-lego-240486710931.us-east1.run.app)';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 18000);
    try {
      const pageResp = await fetch('https://brickset.com/minifigs/year-2023', {
        signal: controller.signal,
        headers: { 'User-Agent': ua, Accept: 'text/html' },
      });
      if (!pageResp.ok) throw new Error(`Brickset minifig page HTTP ${pageResp.status}`);
      await pageResp.text();

      const setCookies =
        typeof pageResp.headers.getSetCookie === 'function'
          ? pageResp.headers.getSetCookie()
          : [pageResp.headers.get('set-cookie')].filter(Boolean);
      const cookieHeader = setCookies
        .map((c) => String(c).split(';')[0].trim())
        .filter(Boolean)
        .join('; ');

      const csvResp = await fetch('https://brickset.com/exportscripts/minifigs/list', {
        signal: controller.signal,
        headers: {
          'User-Agent': ua,
          Accept: 'text/csv,*/*',
          ...(cookieHeader ? { Cookie: cookieHeader } : {}),
        },
      });
      if (!csvResp.ok) throw new Error(`Brickset minifig CSV HTTP ${csvResp.status}`);
      const csvText = await csvResp.text();
      clearTimeout(timeout);

      const cleaned = String(csvText || '').replace(/^\uFEFF/, '');
      const lines = cleaned.split(/\r?\n/);
      if (lines.length < 2) throw new Error('Empty minifig CSV');

      const headers = parseCsvLine(lines[0]);
      const idxId = headers.indexOf('MinifigNumber');
      const idxName = headers.indexOf('MinifigName');
      const idxCat = headers.indexOf('MinifigCategory');
      const idxSetCount = headers.indexOf('SetCount');
      const idxYear = headers.indexOf('YearFrom');
      const idxChar = headers.indexOf('CharacterName');
      const idxNew = headers.indexOf('PriceNew');
      const idxUsed = headers.indexOf('PriceUsed');

      const byId = new Map();
      for (let i = 1; i < lines.length; i++) {
        const line = lines[i];
        if (!line || line.length < 5) continue;
        const vals = parseCsvLine(line);
        const rawId = String(vals[idxId] || '').trim().toLowerCase();
        if (!rawId) continue;

        const name = String(vals[idxName] || rawId).trim();
        const category = String(vals[idxCat] || '').trim();
        const rawTheme = category.split('/')[0]?.trim() || 'Other';
        const theme = normalizeBricksetTheme(rawTheme, name);
        const setCount = Number.parseInt(vals[idxSetCount], 10) || 1;
        const yearParsed = Number.parseInt(vals[idxYear], 10);
        const year = Number.isInteger(yearParsed) && yearParsed >= 1950 && yearParsed <= 2035 ? yearParsed : null;
        const characterName = String(vals[idxChar] || '').trim();
        const priceNew = parsePositivePrice(vals[idxNew]);
        const priceUsed = parsePositivePrice(vals[idxUsed]);

        byId.set(rawId, {
          id: rawId,
          name,
          characterName,
          theme,
          category,
          year,
          setCount,
          priceNew,
          priceUsed,
          imageUrl: `https://img.bricklink.com/ItemImage/MN/0/${encodeURIComponent(rawId)}.png`,
          brickLinkUrl: `https://www.bricklink.com/v2/catalog/catalogitem.page?M=${encodeURIComponent(rawId)}`,
          bricksetUrl: `https://brickset.com/minifigs/${encodeURIComponent(rawId)}`,
        });
      }

      minifigCatalogCache = { fetchedAt: Date.now(), byId };
      return byId;
    } catch (err) {
      clearTimeout(timeout);
      console.error('Minifig catalog fetch failed:', err?.message || err);
      return minifigCatalogCache?.byId || new Map();
    } finally {
      minifigCatalogInFlight = null;
    }
  })();

  return minifigCatalogInFlight;
}

/**
 * Resolve all minifigures across a user's owned LEGO sets with live values and rarity.
 */
app.post('/api/minifigs', async (req, res) => {
  const rawList = Array.isArray(req.body?.sets) ? req.body.sets : [];
  if (rawList.length === 0) {
    return res.json({
      fetchedAt: new Date().toISOString(),
      complete: true,
      pendingYears: 0,
      totalOwnedMinifigs: 0,
      uniqueMinifigs: 0,
      exclusiveMinifigs: 0,
      totalValueUsed: 0,
      totalValueNew: 0,
      minifigs: [],
      setMinifigs: {},
    });
  }

  const requested = [];
  const seenKeys = new Set();
  const yearCounts = new Map();

  for (const item of rawList.slice(0, 500)) {
    const rawNum = String(item?.setNumber || '').trim();
    if (!/^[A-Za-z0-9-]{2,20}$/.test(rawNum)) continue;
    const normKey = rawNum.toUpperCase();
    if (seenKeys.has(normKey)) continue;
    seenKeys.add(normKey);

    const yr = Number(item?.year);
    const validYear = Number.isInteger(yr) && yr >= 1950 && yr <= 2035 ? yr : null;
    if (validYear) {
      yearCounts.set(validYear, (yearCounts.get(validYear) || 0) + 1);
    }

    requested.push({
      rawNum,
      normKey,
      name: String(item?.name || rawNum).trim().slice(0, 160),
      theme: String(item?.theme || 'Other').trim().slice(0, 80),
      year: validYear,
      quantity: Math.max(1, Math.min(99, Math.round(Number(item?.quantity) || 1))),
    });
  }

  const prioritizedYears = Array.from(yearCounts.entries())
    .sort((a, b) => b[1] - a[1] || b[0] - a[0])
    .map(([y]) => y);

  const uncachedYears = prioritizedYears.filter((y) => !isYearFresh(y));
  const catalogPromise = getMinifigCatalog();
  if (uncachedYears.length > 0) {
    enqueueYearsForLivePrices(uncachedYears);
    await Promise.all([catalogPromise, waitForYearProgress(uncachedYears, 4500)]);
  }
  const catalog = await catalogPromise;

  const aggregated = new Map();
  const setMinifigs = {};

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

    const ids = Array.isArray(entry?.minifigNumbers) ? entry.minifigNumbers : [];
    if (ids.length === 0) continue;

    setMinifigs[item.normKey] = ids;

    for (const mfId of ids) {
      let existing = aggregated.get(mfId);
      if (!existing) {
        const meta = catalog.get(mfId);
        existing = {
          id: mfId,
          name: meta?.name || mfId.toUpperCase(),
          characterName: meta?.characterName || '',
          theme: meta?.theme || item.theme || 'Other',
          category: meta?.category || item.theme || 'Other',
          year: meta?.year ?? item.year ?? null,
          setCount: meta?.setCount ?? 1,
          exclusive: (meta?.setCount ?? 1) === 1,
          ownedQty: 0,
          priceUsed: meta?.priceUsed ?? null,
          priceNew: meta?.priceNew ?? null,
          imageUrl:
            meta?.imageUrl ||
            `https://img.bricklink.com/ItemImage/MN/0/${encodeURIComponent(mfId)}.png`,
          brickLinkUrl:
            meta?.brickLinkUrl ||
            `https://www.bricklink.com/v2/catalog/catalogitem.page?M=${encodeURIComponent(mfId)}`,
          bricksetUrl:
            meta?.bricksetUrl || `https://brickset.com/minifigs/${encodeURIComponent(mfId)}`,
          sets: [],
        };
        aggregated.set(mfId, existing);
      }

      existing.ownedQty += item.quantity;
      existing.sets.push({
        setNumber: item.rawNum,
        name: item.name,
        quantity: item.quantity,
      });
    }
  }

  const minifigs = Array.from(aggregated.values()).sort((a, b) => {
    const va = (a.priceUsed ?? a.priceNew ?? 0) * a.ownedQty;
    const vb = (b.priceUsed ?? b.priceNew ?? 0) * b.ownedQty;
    if (vb !== va) return vb - va;
    return a.name.localeCompare(b.name);
  });

  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  let totalOwnedMinifigs = 0;
  let exclusiveMinifigs = 0;
  let totalValueUsed = 0;
  let totalValueNew = 0;

  for (const mf of minifigs) {
    totalOwnedMinifigs += mf.ownedQty;
    if (mf.exclusive) exclusiveMinifigs += 1;
    totalValueUsed += (mf.priceUsed ?? mf.priceNew ?? 0) * mf.ownedQty;
    totalValueNew += (mf.priceNew ?? mf.priceUsed ?? 0) * mf.ownedQty;
  }

  const pendingYears = prioritizedYears.filter((y) => !isYearFresh(y) && yearQueuedSet.has(y)).length;

  res.setHeader('Cache-Control', 'no-cache');
  return res.json({
    fetchedAt: new Date().toISOString(),
    complete: pendingYears === 0,
    pendingYears,
    totalOwnedMinifigs,
    uniqueMinifigs: minifigs.length,
    exclusiveMinifigs,
    totalValueUsed: round2(totalValueUsed),
    totalValueNew: round2(totalValueNew),
    minifigs,
    setMinifigs,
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

// ============================================================================
// Daily End-of-Day Portfolio Valuation Snapshot (Cloud Scheduler -> Cloud Run)
// ============================================================================
const SNAPSHOT_PROJECT_ID = process.env.GCP_PROJECT_ID || 'brickvault-lego-2026';
const SNAPSHOT_FIRESTORE_DB = process.env.FIRESTORE_DATABASE_ID || 'brickvault-db';
const SNAPSHOT_TIMEZONE = process.env.SNAPSHOT_TIMEZONE || 'America/Los_Angeles';
const SNAPSHOT_SCHEDULER_SA =
  process.env.SNAPSHOT_SCHEDULER_SA ||
  `daily-snapshot-scheduler@${SNAPSHOT_PROJECT_ID}.iam.gserviceaccount.com`;
const ALLOWED_SCHEDULER_AUDIENCES = [
  'https://brickvault-lego-240486710931.us-east1.run.app',
  'https://brickvault-lego-pwri3pjg5a-ue.a.run.app',
];

function getLocalSnapshotDate(timeZone = SNAPSHOT_TIMEZONE) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

async function verifyCloudSchedulerOidc(req) {
  const authHeader = String(req.headers.authorization || '');
  const match = authHeader.match(/^Bearer\s+([^\s]+)$/i);
  if (!match) return { ok: false, status: 401, error: 'Missing bearer token' };

  const idToken = match[1];
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const resp = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
      { signal: controller.signal }
    );
    clearTimeout(timeout);
    if (!resp.ok) return { ok: false, status: 401, error: 'Invalid OIDC token' };
    const info = await resp.json();
    const aud = String(info.aud || '');
    const audValid = ALLOWED_SCHEDULER_AUDIENCES.some(
      (prefix) => aud === prefix || aud.startsWith(`${prefix}/`)
    );
    if (info.email_verified !== 'true' || info.email !== SNAPSHOT_SCHEDULER_SA || !audValid) {
      return { ok: false, status: 403, error: 'Unauthorized scheduler principal' };
    }
    return { ok: true, email: info.email };
  } catch {
    clearTimeout(timeout);
    return { ok: false, status: 401, error: 'Token verification failed' };
  }
}

async function getGcpMetadataAccessToken() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
      {
        signal: controller.signal,
        headers: { 'Metadata-Flavor': 'Google' },
      }
    );
    clearTimeout(timeout);
    if (!resp.ok) throw new Error(`Metadata token HTTP ${resp.status}`);
    const data = await resp.json();
    if (!data.access_token) throw new Error('Empty metadata access_token');
    return data.access_token;
  } catch (err) {
    clearTimeout(timeout);
    throw err;
  }
}

function fromFirestoreValue(val) {
  if (!val || typeof val !== 'object') return null;
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('nullValue' in val) return null;
  return null;
}

function fromFirestoreFields(fields) {
  const out = {};
  if (!fields || typeof fields !== 'object') return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = fromFirestoreValue(v);
  }
  return out;
}

function toFirestoreSnapshotFields(snap) {
  const toDouble = (n) => ({ doubleValue: Math.round((Number(n) || 0) * 100) / 100 });
  const toInt = (n) => ({ integerValue: String(Math.max(0, Math.round(Number(n) || 0))) });
  return {
    ownerId: { stringValue: String(snap.ownerId) },
    date: { stringValue: String(snap.date) },
    totalValueUsed: toDouble(snap.totalValueUsed),
    totalValueSealed: toDouble(snap.totalValueSealed),
    totalRetail: toDouble(snap.totalRetail),
    totalCostBasis: toDouble(snap.totalCostBasis),
    totalSets: toInt(snap.totalSets),
    uniqueSets: toInt(snap.uniqueSets),
    totalPieces: toInt(snap.totalPieces),
    createdAt: { stringValue: String(snap.createdAt) },
    updatedAt: { stringValue: String(snap.updatedAt) },
  };
}

function getFirestoreBaseUrl() {
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(SNAPSHOT_PROJECT_ID)}/databases/${encodeURIComponent(SNAPSHOT_FIRESTORE_DB)}/documents`;
}

async function listAllFirestoreLegoSets(accessToken) {
  const base = getFirestoreBaseUrl();
  const docs = [];
  let pageToken = '';
  for (let page = 0; page < 50; page++) {
    const url = `${base}/lego_sets?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!resp.ok) {
      const body = await resp.text().catch(() => '');
      throw new Error(`Firestore list lego_sets HTTP ${resp.status}: ${body.slice(0, 200)}`);
    }
    const json = await resp.json();
    if (Array.isArray(json.documents)) {
      for (const d of json.documents) {
        docs.push(fromFirestoreFields(d.fields));
      }
    }
    if (!json.nextPageToken) break;
    pageToken = json.nextPageToken;
  }
  return docs;
}

async function getExistingSnapshotCreatedAt(accessToken, docId) {
  const url = `${getFirestoreBaseUrl()}/portfolio_snapshots/${encodeURIComponent(docId)}`;
  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    const fields = fromFirestoreFields(json.fields);
    return typeof fields.createdAt === 'string' && fields.createdAt.length > 0
      ? fields.createdAt
      : null;
  } catch {
    return null;
  }
}

async function upsertPortfolioSnapshotDoc(accessToken, docId, snap) {
  const url = `${getFirestoreBaseUrl()}/portfolio_snapshots/${encodeURIComponent(docId)}`;
  const resp = await fetch(url, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields: toFirestoreSnapshotFields(snap) }),
  });
  if (!resp.ok) {
    const body = await resp.text().catch(() => '');
    throw new Error(`Firestore upsert portfolio_snapshots/${docId} HTTP ${resp.status}: ${body.slice(0, 200)}`);
  }
}

function lookupLivePriceEntry(setNumber, year) {
  const normKey = String(setNumber || '').trim().toUpperCase();
  if (!normKey) return null;
  const withVariant = normKey.includes('-') ? normKey : `${normKey}-1`;

  if (year && yearPriceCache.has(year)) {
    const ym = yearPriceCache.get(year).bySetNumber;
    const hit = ym.get(normKey) || ym.get(withVariant);
    if (hit) return hit;
  }
  for (const cached of yearPriceCache.values()) {
    const hit = cached.bySetNumber.get(normKey) || cached.bySetNumber.get(withVariant);
    if (hit) return hit;
  }
  return null;
}

/**
 * End-of-day automated snapshot endpoint triggered by Google Cloud Scheduler.
 * Refreshes live Brickset prices for all release years in active collections,
 * computes daily Built/Used and New/Sealed portfolio totals per owner, and writes
 * to Firestore `portfolio_snapshots/{ownerId}_{YYYY-MM-DD}`.
 */
app.post('/api/cron/daily-snapshot', async (req, res) => {
  const authCheck = await verifyCloudSchedulerOidc(req);
  if (!authCheck.ok) {
    return res.status(authCheck.status).json({ error: authCheck.error });
  }

  try {
    const accessToken = await getGcpMetadataAccessToken();
    const allSets = await listAllFirestoreLegoSets(accessToken);

    const byOwner = new Map();
    const yearCounts = new Map();
    for (const s of allSets) {
      const ownerId = typeof s.ownerId === 'string' ? s.ownerId.trim() : '';
      if (!ownerId) continue;
      if (!byOwner.has(ownerId)) byOwner.set(ownerId, []);
      byOwner.get(ownerId).push(s);

      const yr = Number(s.year);
      if (Number.isInteger(yr) && yr >= 1950 && yr <= 2035) {
        yearCounts.set(yr, (yearCounts.get(yr) || 0) + 1);
      }
    }

    const prioritizedYears = Array.from(yearCounts.entries())
      .sort((a, b) => b[1] - a[1] || b[0] - a[0])
      .map(([y]) => y);

    if (prioritizedYears.length > 0) {
      enqueueYearsForLivePrices(prioritizedYears);
      await waitForYearProgress(prioritizedYears, 110000);
    }

    const date = getLocalSnapshotDate(SNAPSHOT_TIMEZONE);
    const nowIso = new Date().toISOString();
    const results = [];

    for (const [ownerId, ownerSets] of byOwner.entries()) {
      let totalValueUsed = 0;
      let totalValueSealed = 0;
      let totalRetail = 0;
      let totalCostBasis = 0;
      let totalSets = 0;
      let totalPieces = 0;

      for (const s of ownerSets) {
        const qty = Math.max(1, Math.round(Number(s.quantity) || 1));
        const yr = Number(s.year) || 0;
        const live = lookupLivePriceEntry(s.setNumber, yr);

        const retail =
          live && live.retailPrice !== null && Number.isFinite(live.retailPrice) && live.retailPrice > 0
            ? live.retailPrice
            : Number(s.retailPrice) || 0;
        const used =
          live &&
          live.marketValueUsed !== null &&
          Number.isFinite(live.marketValueUsed) &&
          live.marketValueUsed > 0
            ? live.marketValueUsed
            : Number(s.marketValueUsed) || 0;
        const sealed =
          live &&
          live.marketValueSealed !== null &&
          Number.isFinite(live.marketValueSealed) &&
          live.marketValueSealed > 0
            ? live.marketValueSealed
            : Number(s.marketValueSealed) || 0;

        const paidUnit =
          s.actuallyPaid !== null && s.actuallyPaid !== undefined && Number.isFinite(Number(s.actuallyPaid))
            ? Number(s.actuallyPaid)
            : retail;

        totalSets += qty;
        totalPieces += Math.max(0, Math.round(Number(s.partCount) || 0)) * qty;
        totalValueUsed += used * qty;
        totalValueSealed += sealed * qty;
        totalRetail += retail * qty;
        totalCostBasis += paidUnit * qty;
      }

      const docId = `${ownerId}_${date}`;
      const existingCreatedAt = await getExistingSnapshotCreatedAt(accessToken, docId);
      const snap = {
        ownerId,
        date,
        totalValueUsed: Math.round(totalValueUsed * 100) / 100,
        totalValueSealed: Math.round(totalValueSealed * 100) / 100,
        totalRetail: Math.round(totalRetail * 100) / 100,
        totalCostBasis: Math.round(totalCostBasis * 100) / 100,
        totalSets,
        uniqueSets: ownerSets.length,
        totalPieces,
        createdAt: existingCreatedAt || nowIso,
        updatedAt: nowIso,
      };

      await upsertPortfolioSnapshotDoc(accessToken, docId, snap);
      results.push({
        date,
        uniqueSets: snap.uniqueSets,
        totalSets: snap.totalSets,
        totalValueUsed: snap.totalValueUsed,
        totalValueSealed: snap.totalValueSealed,
      });
    }

    return res.json({
      status: 'ok',
      date,
      timeZone: SNAPSHOT_TIMEZONE,
      ownersSnapshotted: results.length,
      totalSetsProcessed: allSets.length,
      yearsWarmed: prioritizedYears.filter((y) => isYearFresh(y)).length,
      totalYears: prioritizedYears.length,
      snapshots: results,
    });
  } catch (err) {
    console.error('Daily snapshot job failed:', err);
    return res.status(500).json({ error: err?.message || 'Daily snapshot failed' });
  }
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
