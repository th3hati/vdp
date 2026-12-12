import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  addBugReportEntry,
  recordServerError,
  saveBugReportAttachment,
} from './adminStore.js';
import { applyCorsHeaders, getClientIp, rejectDisallowedOrigin } from './httpSecurity.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAX_BODY_BYTES = 8 * 1024 * 1024;
const MAX_ATTACHMENT_BYTES = 2.5 * 1024 * 1024;
const MAX_ATTACHMENTS = 3;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX = 5;
const ipHits = new Map();

function detectImageTypeFromBuffer(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: 'png', mime: 'image/png' };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  const head6 = buf.subarray(0, 6).toString('ascii');
  if (head6 === 'GIF87a' || head6 === 'GIF89a') {
    return { ext: 'gif', mime: 'image/gif' };
  }
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return null;
}

function parseAttachments(rawList) {
  if (!Array.isArray(rawList) || rawList.length === 0) return [];
  const parsed = [];
  for (const raw of rawList.slice(0, MAX_ATTACHMENTS)) {
    if (typeof raw !== 'string') continue;
    const match = raw
      .trim()
      .match(/^data:image\/(?:png|jpeg|jpg|webp|gif)(?:;[a-z0-9._=-]+)*;base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) continue;
    try {
      const buf = Buffer.from(match[1].replace(/\s+/g, ''), 'base64');
      if (buf.length === 0 || buf.length > MAX_ATTACHMENT_BYTES) continue;
      const detected = detectImageTypeFromBuffer(buf);
      if (!detected) continue;
      parsed.push({ buf, ext: detected.ext, mime: detected.mime });
    } catch {}
  }
  return parsed;
}

function readEnvValueFromFile(filePath, key) {
  try {
    if (!fs.existsSync(filePath)) return '';
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const m = trimmed.match(new RegExp(`^${key}\\s*=\\s*(.+)$`));
      if (m) {
        return m[1].trim().replace(/^['"]|['"]$/g, '');
      }
    }
  } catch {}
  return '';
}

function getTelegramConfig() {
  const localEnvPath = path.resolve(__dirname, '..', '.env.local');
  const serverEnvPath = path.resolve(__dirname, '.env');

  const token =
    (process.env.TELEGRAM_BOT_TOKEN || '').trim() ||
    readEnvValueFromFile(serverEnvPath, 'TELEGRAM_BOT_TOKEN') ||
    readEnvValueFromFile(localEnvPath, 'TELEGRAM_BOT_TOKEN');

  const chatId =
    (process.env.TELEGRAM_CHAT_ID || '').trim() ||
    readEnvValueFromFile(serverEnvPath, 'TELEGRAM_CHAT_ID') ||
    readEnvValueFromFile(localEnvPath, 'TELEGRAM_CHAT_ID');

  return { token, chatId };
}

function sendJson(req, res, status, payload) {
  applyCorsHeaders(req, res);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=UTF-8',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function isRateLimited(ip) {
  const now = Date.now();
  const prev = (ipHits.get(ip) || []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (prev.length >= RATE_LIMIT_MAX) {
    ipHits.set(ip, prev);
    return true;
  }
  prev.push(now);
  ipHits.set(ip, prev);
  if (ipHits.size > 500) {
    for (const [k, v] of ipHits.entries()) {
      if (v.every((t) => now - t >= RATE_LIMIT_WINDOW_MS)) {
        ipHits.delete(k);
      }
    }
  }
  return false;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

export async function handleBugReportRequest(req, res) {
  if (rejectDisallowedOrigin(req, res)) {
    return;
  }

  if (req.method === 'OPTIONS') {
    applyCorsHeaders(req, res);
    res.writeHead(204, {
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
    });
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    sendJson(req, res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  const clientIp = getClientIp(req);

  if (isRateLimited(clientIp)) {
    sendJson(req, res, 429, {
      ok: false,
      error: 'Слишком много сообщений. Попробуйте через несколько минут.',
    });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    sendJson(req, res, 400, { ok: false, error: err?.message || 'Invalid request body' });
    return;
  }

  const rawAttachments = parseAttachments(body?.attachments);
  const message = typeof body?.message === 'string' ? body.message.trim() : '';
  if (message.length < 3 && rawAttachments.length === 0) {
    sendJson(req, res, 400, {
      ok: false,
      error: 'Опишите ошибку подробнее (минимум 3 символа) или прикрепите скриншот.',
    });
    return;
  }
  if (message.length > 2000) {
    sendJson(req, res, 400, { ok: false, error: 'Сообщение слишком длинное (максимум 2000 символов).' });
    return;
  }

  const reportId = `br-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const savedAttachments = rawAttachments.map((att, idx) =>
    saveBugReportAttachment(reportId, idx, att.ext, att.buf)
  );

  const category = typeof body?.category === 'string' ? body.category.trim().slice(0, 60) : '';
  const pageUrl = typeof body?.pageUrl === 'string' ? body.pageUrl.trim().slice(0, 400) : '';
  const userEmail = typeof body?.userEmail === 'string' ? body.userEmail.trim().slice(0, 120) : '';
  const contact = typeof body?.contact === 'string' ? body.contact.trim().slice(0, 120) : '';
  const meta = body?.meta && typeof body.meta === 'object' ? body.meta : {};

  const { token, chatId } = getTelegramConfig();

  const effectiveMessage = message || '(Скриншот без текста)';
  const lines = [
    '🐞 Новый баг-репорт VDP',
    category ? `Категория: ${category}` : null,
    `Описание:\n${effectiveMessage}`,
    userEmail ? `Аккаунт: ${userEmail}` : null,
    contact ? `Контакт: ${contact}` : null,
    pageUrl ? `Страница: ${pageUrl}` : null,
    rawAttachments.length > 0 ? `Скриншоты: ${rawAttachments.length} шт.` : null,
  ].filter(Boolean);
  const fullText = lines.join('\n\n');

  const sendTelegramText = async () => {
    const tgRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: fullText,
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(8000),
    });
    const tgData = await tgRes.json().catch(() => null);
    return { ok: Boolean(tgRes.ok && tgData?.ok), status: tgRes.status, data: tgData };
  };

  let telegramSent = false;
  if (token && chatId) {
    try {
      if (rawAttachments.length === 1) {
        const photo = rawAttachments[0];
        const form = new FormData();
        form.append('chat_id', chatId);
        form.append('photo', new Blob([photo.buf], { type: photo.mime }), `screenshot.${photo.ext}`);
        if (fullText.length <= 1024) {
          form.append('caption', fullText);
        } else {
          form.append('caption', `🐞 Новый баг-репорт VDP (${category || 'Другое'})`);
        }
        const photoRes = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(12000),
        });
        const photoData = await photoRes.json().catch(() => null);
        if (photoRes.ok && photoData?.ok) {
          telegramSent = true;
          if (fullText.length > 1024) {
            await sendTelegramText().catch(() => {});
          }
        } else {
          const fallback = await sendTelegramText();
          telegramSent = fallback.ok;
          if (!fallback.ok) {
            recordServerError({
              source: 'bugreport',
              level: 'warn',
              message: 'Telegram photo & fallback notification failed for bug report',
              details: JSON.stringify(photoData || fallback.data || { status: photoRes.status }),
            });
          }
        }
      } else if (rawAttachments.length > 1) {
        const form = new FormData();
        form.append('chat_id', chatId);
        const mediaPayload = rawAttachments.map((photo, idx) => {
          const fieldName = `photo${idx}`;
          form.append(fieldName, new Blob([photo.buf], { type: photo.mime }), `screenshot_${idx}.${photo.ext}`);
          return {
            type: 'photo',
            media: `attach://${fieldName}`,
            ...(idx === 0 && fullText.length <= 1024 ? { caption: fullText } : {}),
          };
        });
        form.append('media', JSON.stringify(mediaPayload));
        const mediaRes = await fetch(`https://api.telegram.org/bot${token}/sendMediaGroup`, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(15000),
        });
        const mediaData = await mediaRes.json().catch(() => null);
        if (mediaRes.ok && mediaData?.ok) {
          telegramSent = true;
          if (fullText.length > 1024) {
            await sendTelegramText().catch(() => {});
          }
        } else {
          const fallback = await sendTelegramText();
          telegramSent = fallback.ok;
          if (!fallback.ok) {
            recordServerError({
              source: 'bugreport',
              level: 'warn',
              message: 'Telegram mediaGroup & fallback notification failed for bug report',
              details: JSON.stringify(mediaData || fallback.data || { status: mediaRes.status }),
            });
          }
        }
      } else {
        const resTg = await sendTelegramText();
        if (!resTg.ok) {
          console.error('[VDP][BugReport] Telegram API error:', resTg.data);
          recordServerError({
            source: 'bugreport',
            level: 'warn',
            message: 'Telegram notification failed for bug report',
            details: JSON.stringify(resTg.data || { status: resTg.status }),
          });
        } else {
          telegramSent = true;
        }
      }
    } catch (err) {
      console.error('[VDP][BugReport] Request failed:', err);
      recordServerError({
        source: 'bugreport',
        level: 'warn',
        message: 'Telegram request failed for bug report',
        details: err?.message || String(err),
      });
    }
  }

  addBugReportEntry({
    id: reportId,
    category,
    message: effectiveMessage,
    contact,
    userEmail,
    pageUrl,
    attachments: savedAttachments,
    meta,
    telegramSent,
  });

  sendJson(req, res, 200, { ok: true, telegramSent });
}
