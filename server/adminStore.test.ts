import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addBugReportEntry,
  createSiteVersion,
  deleteBugReportEntry,
  deleteSiteVersion,
  getBugReportAttachmentPath,
  getBugReportCounts,
  getCurrentSiteVersion,
  listBugReports,
  listSiteVersions,
  resetAdminStoreCacheForTests,
  saveBugReportAttachment,
  updateBugReportEntry,
  updateSiteVersion,
} from './adminStore.js';

describe('adminStore persistent bug reports & site versions', () => {
  let tmpRoot = '';
  let dataDir = '';
  let legacyCacheDir = '';

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vdp-admin-store-'));
    dataDir = path.join(tmpRoot, 'data');
    legacyCacheDir = path.join(tmpRoot, 'legacy-cache');
    process.env.VDP_DATA_DIR = dataDir;
    process.env.VDP_LEGACY_CACHE_DIR = legacyCacheDir;
    resetAdminStoreCacheForTests();
  });

  afterEach(() => {
    delete process.env.VDP_DATA_DIR;
    delete process.env.VDP_LEGACY_CACHE_DIR;
    resetAdminStoreCacheForTests();
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {}
  });

  it('persists bug reports across memory cache resets and tracks status counts', () => {
    const r1 = addBugReportEntry({
      category: 'Интерфейс',
      message: 'Футер работает отлично',
      contact: '@user1',
      userEmail: 'u1@example.com',
      pageUrl: 'https://vdp.thehati.com/movie/123',
    });
    const r2 = addBugReportEntry({
      category: 'Плеер / видео',
      message: 'Проверка второго репорта',
      contact: '@user2',
      userEmail: 'u2@example.com',
      pageUrl: 'https://vdp.thehati.com/',
    });

    updateBugReportEntry(r1.id, { status: 'in_progress', adminNote: 'Смотрим' });

    resetAdminStoreCacheForTests();

    const all = listBugReports({ status: 'all' });
    expect(all).toHaveLength(2);
    expect(all.map((x: any) => x.id)).toEqual([r2.id, r1.id]);

    const counts = getBugReportCounts();
    expect(counts).toEqual({
      total: 2,
      new: 1,
      in_progress: 1,
      resolved: 0,
      ignored: 0,
    });

    expect(fs.existsSync(path.join(dataDir, 'bug-reports.bak.json'))).toBe(true);
  });

  it('automatically recovers bug reports from .bak.json if primary file is corrupted', () => {
    const r1 = addBugReportEntry({
      category: 'Другое',
      message: 'Первый важный репорт',
    });
    const r2 = addBugReportEntry({
      category: 'Другое',
      message: 'Второй важный репорт',
    });

    updateBugReportEntry(r2.id, { status: 'resolved' });

    fs.writeFileSync(path.join(dataDir, 'bug-reports.json'), '{broken json', 'utf8');
    resetAdminStoreCacheForTests();

    const recovered = listBugReports({ status: 'all' });
    expect(recovered.length).toBeGreaterThanOrEqual(2);
    expect(recovered.some((r: any) => r.id === r1.id)).toBe(true);
    expect(recovered.some((r: any) => r.id === r2.id)).toBe(true);

    const restoredRaw = JSON.parse(
      fs.readFileSync(path.join(dataDir, 'bug-reports.json'), 'utf8')
    );
    expect(Array.isArray(restoredRaw)).toBe(true);
  });

  it('migrates legacy .cache bug reports and attachments into data directory', () => {
    fs.mkdirSync(path.join(legacyCacheDir, 'bug-uploads'), { recursive: true });
    const legacyAttachment = 'br-legacy1-0.png';
    fs.writeFileSync(
      path.join(legacyCacheDir, 'bug-uploads', legacyAttachment),
      Buffer.from([0x89, 0x50, 0x4e, 0x47])
    );
    fs.writeFileSync(
      path.join(legacyCacheDir, 'bug-reports.json'),
      JSON.stringify([
        {
          id: 'br-legacy1',
          status: 'new',
          adminNote: '',
          createdAt: 1700000000000,
          updatedAt: 1700000000000,
          category: 'Интерфейс',
          message: 'Старый репорт из .cache',
          contact: '@legacy',
          userEmail: '',
          pageUrl: 'https://vdp.thehati.com/',
          attachments: [legacyAttachment],
          meta: {},
          telegramSent: true,
        },
      ]),
      'utf8'
    );

    resetAdminStoreCacheForTests();

    const migrated = listBugReports({ status: 'all' });
    expect(migrated).toHaveLength(1);
    expect(migrated[0].id).toBe('br-legacy1');
    expect(fs.existsSync(path.join(dataDir, 'bug-reports.json'))).toBe(true);

    const attPath = getBugReportAttachmentPath(legacyAttachment);
    expect(attPath).toBe(path.join(dataDir, 'bug-uploads', legacyAttachment));
    expect(fs.existsSync(attPath!)).toBe(true);

    const newId = 'br-newatt1';
    const savedName = saveBugReportAttachment(newId, 0, 'webp', Buffer.from('RIFFxxxxWEBP'));
    addBugReportEntry({
      id: newId,
      message: 'С вложением',
      attachments: [savedName],
    });
    expect(deleteBugReportEntry(newId)).toBe(true);
    expect(fs.existsSync(path.join(dataDir, 'bug-uploads', savedName))).toBe(false);
  });

  it('starts with empty versions list and manages current version lifecycle cleanly', () => {
    expect(listSiteVersions()).toEqual([]);
    expect(getCurrentSiteVersion()).toBeNull();

    const v1 = createSiteVersion(
      {
        version: 'v1.0.0',
        title: 'Первый релиз',
        releaseDate: '2026-11-25',
        changes: [{ type: 'added', text: 'Система версий' }],
        isCurrent: true,
      },
      'admin@vdp.test'
    );
    expect(getCurrentSiteVersion()?.id).toBe(v1.id);

    const v2 = createSiteVersion(
      {
        version: 'v1.1.0',
        title: 'Второй релиз',
        releaseDate: '2026-11-26',
        changes: [{ type: 'fixed', text: 'Исправлен баг' }],
        isCurrent: true,
      },
      'admin@vdp.test'
    );

    resetAdminStoreCacheForTests();

    const list = listSiteVersions();
    expect(list).toHaveLength(2);
    expect(getCurrentSiteVersion()?.id).toBe(v2.id);
    expect(list.find((v: any) => v.id === v1.id)?.isCurrent).toBe(false);

    // Switch current back to v1
    updateSiteVersion(v1.id, { isCurrent: true });
    expect(getCurrentSiteVersion()?.id).toBe(v1.id);

    // Delete current v1 -> v2 automatically becomes current
    expect(deleteSiteVersion(v1.id)).toBe(true);
    expect(getCurrentSiteVersion()?.id).toBe(v2.id);
  });
});
