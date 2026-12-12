import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { applyCorsHeaders, rejectDisallowedOrigin } from './httpSecurity.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CACHE_DIR = path.join(__dirname, '.cache', 'images');
const MAX_CACHE_BYTES =
  (parseInt(process.env.MAX_IMAGE_CACHE_MB || '1500', 10) || 1500) * 1024 * 1024;
let writesSinceLastPrune = 0;
let pruneRunning = false;

if (!fs.existsSync(CACHE_DIR)) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
}

const ALLOWED_WIDTHS = new Set([92, 154, 185, 300, 342, 500, 780, 1280]);

const UPSTREAM_MIRRORS = [
  'https://image.tmdb.org/t/p',
  'https://imagetmdb.nackhui.com/t/p',
];

function getCacheFilePath(width, imagePath) {
  const cleanPath = imagePath.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 160);
  return path.join(CACHE_DIR, `w${width}_${cleanPath}`);
}

function detectImageMime(buf, cleanPath = '') {
  if (Buffer.isBuffer(buf) && buf.length >= 12) {
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return 'image/png';
    }
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return 'image/jpeg';
    }
    if (
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x45 &&
      buf[10] === 0x42 &&
      buf[11] === 0x50
    ) {
      return 'image/webp';
    }
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
      return 'image/gif';
    }
    const boxBrand = buf.subarray(4, 12).toString('ascii');
    if (boxBrand.startsWith('ftypavif') || boxBrand.startsWith('ftypavis')) {
      return 'image/avif';
    }
  }
  const lower = String(cleanPath || '').toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'image/jpeg';
}

async function readMagicMime(filePath, cleanPath) {
  let fh = null;
  try {
    fh = await fs.promises.open(filePath, 'r');
    const head = Buffer.alloc(16);
    const { bytesRead } = await fh.read(head, 0, 16, 0);
    return detectImageMime(head.subarray(0, bytesRead), cleanPath);
  } catch {
    return detectImageMime(null, cleanPath);
  } finally {
    await fh?.close().catch(() => {});
  }
}

async function pruneImageCacheIfNeeded() {
  if (pruneRunning) return;
  pruneRunning = true;
  try {
    const entries = await fs.promises.readdir(CACHE_DIR, { withFileTypes: true });
    const files = [];
    let total = 0;
    for (const entry of entries) {
      if (!entry.isFile() || entry.name.endsWith('.tmp')) continue;
      const fp = path.join(CACHE_DIR, entry.name);
      try {
        const st = await fs.promises.stat(fp);
        total += st.size;
        files.push({ fp, size: st.size, mtimeMs: st.mtimeMs });
      } catch {}
    }
    if (total <= MAX_CACHE_BYTES) return;
    files.sort((a, b) => a.mtimeMs - b.mtimeMs);
    const targetBytes = Math.floor(MAX_CACHE_BYTES * 0.8);
    for (const item of files) {
      if (total <= targetBytes) break;
      try {
        await fs.promises.unlink(item.fp);
        total -= item.size;
      } catch {}
    }
  } catch {} finally {
    pruneRunning = false;
  }
}

async function writeCacheFileAtomic(cacheFile, buffer) {
  const tmpFile = `${cacheFile}.${process.pid}.${Date.now()}.tmp`;
  try {
    await fs.promises.writeFile(tmpFile, buffer);
    await fs.promises.rename(tmpFile, cacheFile);
    writesSinceLastPrune += 1;
    if (writesSinceLastPrune >= 50) {
      writesSinceLastPrune = 0;
      void pruneImageCacheIfNeeded();
    }
  } catch (err) {
    await fs.promises.unlink(tmpFile).catch(() => {});
    console.warn('[VDP][ImageCache] Ошибка сохранения кеша:', err.message);
  }
}

const MAX_CONCURRENT_IMAGE_FETCHES = 20;
let activeImageFetches = 0;
const imageFetchWaitQueue = [];
const inflightImageFetches = new Map();

function acquireImageSlot() {
  if (activeImageFetches < MAX_CONCURRENT_IMAGE_FETCHES) {
    activeImageFetches += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    imageFetchWaitQueue.push(resolve);
  });
}

function releaseImageSlot() {
  const next = imageFetchWaitQueue.shift();
  if (next) {
    next();
  } else {
    activeImageFetches = Math.max(0, activeImageFetches - 1);
  }
}

export async function fetchFastestImage(width, imagePath) {
  const cleanPath = imagePath.startsWith('/') ? imagePath : `/${imagePath}`;
  const widthSegment = `w${width}`;
  const key = `${widthSegment}:${cleanPath}`;

  if (inflightImageFetches.has(key)) {
    return inflightImageFetches.get(key);
  }

  const task = (async () => {
    await acquireImageSlot();
    const controllers = UPSTREAM_MIRRORS.map(() => new AbortController());
    try {
      const fetchPromises = UPSTREAM_MIRRORS.map(async (origin, idx) => {
        const targetUrl = `${origin}/${widthSegment}${cleanPath}`;
        const controller = controllers[idx];
        const timeout = setTimeout(() => controller.abort(), 8000);

        try {
          const res = await fetch(targetUrl, {
            signal: controller.signal,
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
              Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
            },
          });

          if (!res.ok) {
            throw new Error(`Upstream ${origin} returned HTTP ${res.status}`);
          }

          const arrayBuf = await res.arrayBuffer();
          const buffer = Buffer.from(arrayBuf);
          if (buffer.length < 200 || buffer.length > 10 * 1024 * 1024) {
            throw new Error(`Upstream ${origin} returned invalid image size (${buffer.length} bytes)`);
          }

          const contentType =
            res.headers.get('content-type')?.split(';')[0]?.trim() ||
            detectImageMime(buffer, cleanPath);

          // Abort losing mirror(s) immediately once a winner succeeds
          controllers.forEach((other, otherIdx) => {
            if (otherIdx !== idx) {
              try { other.abort(); } catch {}
            }
          });
          return { buffer, contentType, origin };
        } finally {
          clearTimeout(timeout);
        }
      });

      return await Promise.any(fetchPromises);
    } finally {
      controllers.forEach((c) => {
        try { c.abort(); } catch {}
      });
      releaseImageSlot();
    }
  })().finally(() => {
    inflightImageFetches.delete(key);
  });

  inflightImageFetches.set(key, task);
  return task;
}

export async function handleImageProxyRequest(req, res, parsedUrl) {
  if (rejectDisallowedOrigin(req, res)) {
    return;
  }
  applyCorsHeaders(req, res);

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  const imagePath = parsedUrl.searchParams.get('p') || parsedUrl.searchParams.get('path');
  const widthParam = parseInt(parsedUrl.searchParams.get('w') || '342', 10);
  const width = ALLOWED_WIDTHS.has(widthParam) ? widthParam : 342;

  if (
    !imagePath ||
    typeof imagePath !== 'string' ||
    !imagePath.trim() ||
    !/^\/?[a-zA-Z0-9_-]+\.(?:jpg|jpeg|png|webp|gif|svg)$/i.test(imagePath.trim())
  ) {
    res.statusCode = 400;
    res.setHeader('Content-Type', 'text/plain; charset=UTF-8');
    res.end('Invalid or missing image path');
    return;
  }

  const cleanPath = imagePath.trim();
  const cacheFile = getCacheFilePath(width, cleanPath);

  if (fs.existsSync(cacheFile)) {
    try {
      const stats = await fs.promises.stat(cacheFile);
      if (stats.size > 200) {
        const etag = `"${stats.size.toString(16)}-${Math.trunc(stats.mtimeMs).toString(16)}"`;
        if (req.headers['if-none-match'] === etag) {
          res.statusCode = 304;
          res.end();
          return;
        }

        const mimeType = await readMagicMime(cacheFile, cleanPath);
        res.statusCode = 200;
        res.setHeader('Content-Type', mimeType);
        res.setHeader('Content-Length', stats.size);
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.setHeader('ETag', etag);
        res.setHeader('X-Cache-Status', 'HIT');

        if (req.method === 'HEAD') {
          res.end();
          return;
        }

        const readStream = fs.createReadStream(cacheFile);
        readStream.on('error', () => {
          if (!res.headersSent) res.statusCode = 502;
          res.end();
        });
        readStream.pipe(res);
        return;
      }
    } catch {}
  }

  try {
    const { buffer, contentType } = await fetchFastestImage(width, cleanPath);

    void writeCacheFileAtomic(cacheFile, buffer);

    const hash = crypto.createHash('md5').update(buffer).digest('hex');
    const etag = `"${hash}"`;

    res.statusCode = 200;
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', buffer.length);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('ETag', etag);
    res.setHeader('X-Cache-Status', 'MISS');

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    res.end(buffer);
  } catch (err) {
    console.warn(`[VDP][ImageCache] Ошибка загрузки изображения ${cleanPath}:`, err.message);
    const fallbackUrl = `https://image.tmdb.org/t/p/w${width}${cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`}`;
    res.statusCode = 302;
    res.setHeader('Location', fallbackUrl);
    res.end();
  }
}

export async function getImageCacheStats() {
  try {
    if (!fs.existsSync(CACHE_DIR)) {
      return { files: 0, totalBytes: 0 };
    }
    const entries = await fs.promises.readdir(CACHE_DIR, { withFileTypes: true });
    let files = 0;
    let totalBytes = 0;
    for (const entry of entries) {
      if (!entry.isFile() || entry.name.endsWith('.tmp')) continue;
      files += 1;
      try {
        const st = await fs.promises.stat(path.join(CACHE_DIR, entry.name));
        totalBytes += st.size;
      } catch {}
    }
    return { files, totalBytes };
  } catch {
    return { files: 0, totalBytes: 0 };
  }
}

export async function clearImageCache() {
  let deleted = 0;
  try {
    if (!fs.existsSync(CACHE_DIR)) return { deleted };
    const entries = await fs.promises.readdir(CACHE_DIR, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      try {
        await fs.promises.unlink(path.join(CACHE_DIR, entry.name));
        deleted += 1;
      } catch {}
    }
  } catch {}
  return { deleted };
}
