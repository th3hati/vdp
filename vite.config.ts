import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
// @ts-ignore
import { handleTorrentRequest } from './server/torrentStreamer.js';
// @ts-ignore
import { handleImageProxyRequest } from './server/imageProxy.js';
// @ts-ignore
import { handleIntroDbRequest } from './server/introDbProxy.js';
// @ts-ignore
import { handleTmdbProxyRequest } from './server/tmdbProxy.js';
// @ts-ignore
import { handleSearchRequest, initSearchIndex } from './server/searchIndex.js';
// @ts-ignore
import { handleJacredRequest } from './server/jacredProxy.js';
// @ts-ignore
import { handleKodikRequest } from './server/kodikProxy.js';
// @ts-ignore
import { handleSubtitleProxyRequest } from './server/subtitleProxy.js';
// @ts-ignore
import { handleBugReportRequest } from './server/bugReport.js';
// @ts-ignore
import {
  handleAdminRequest,
  handlePublicConfigRequest,
  handlePublicVersionsRequest,
} from './server/adminApi.js';

function vdpApiPlugin() {
  return {
    name: 'vdp-api',
    configureServer(server: any) {
      initSearchIndex();
      server.middlewares.use(async (req: any, res: any, next: any) => {
        if (req.url && req.url.startsWith('/api/torrent/')) {
          const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
          await handleTorrentRequest(req, res, parsedUrl);
          return;
        }
        if (req.url && req.url.startsWith('/api/img')) {
          const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
          await handleImageProxyRequest(req, res, parsedUrl);
          return;
        }
        if (req.url && req.url.startsWith('/api/introdb')) {
          const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
          await handleIntroDbRequest(req, res, parsedUrl);
          return;
        }
        if (req.url && (req.url === '/api/search' || req.url.startsWith('/api/search?') || req.url === '/api/search/stats')) {
          const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
          await handleSearchRequest(req, res, parsedUrl);
          return;
        }
        if (req.url && req.url.startsWith('/api/tmdb/')) {
          const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
          await handleTmdbProxyRequest(req, res, parsedUrl);
          return;
        }
        if (req.url && req.url.startsWith('/api/jacred/search')) {
          const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
          await handleJacredRequest(req, res, parsedUrl);
          return;
        }
        if (req.url && req.url.startsWith('/api/kodik/search')) {
          const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
          await handleKodikRequest(req, res, parsedUrl);
          return;
        }
        if (req.url && req.url.startsWith('/api/subtitles/')) {
          const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
          await handleSubtitleProxyRequest(req, res, parsedUrl);
          return;
        }
        if (req.url && req.url.startsWith('/api/report')) {
          await handleBugReportRequest(req, res);
          return;
        }
        if (req.url && req.url.startsWith('/api/config/public')) {
          await handlePublicConfigRequest(req, res);
          return;
        }
        if (req.url && (req.url === '/api/versions' || req.url.startsWith('/api/versions?'))) {
          await handlePublicVersionsRequest(req, res);
          return;
        }
        if (req.url && req.url.startsWith('/api/admin/')) {
          const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
          await handleAdminRequest(req, res, parsedUrl);
          return;
        }
        next();
      });
    },
  };
}

export default defineConfig(() => {
  return {
    base: '/',
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('hls.js')) return 'vendor-hls';
              if (id.includes('firebase') || id.includes('@firebase')) return 'vendor-firebase';
              if (id.includes('@tabler/icons-react')) return 'vendor-icons';
              if (id.includes('react-dom') || id.includes('react')) return 'vendor-react';
            }
            if (id.includes('plTranslations') || id.includes('ukTranslations')) {
              return 'i18n-dicts';
            }
          },
        },
      },
    },
    plugins: [react(), vdpApiPlugin()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
