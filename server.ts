import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ROOT_DIR = path.resolve(__dirname);
const BOT_DIR = path.resolve(ROOT_DIR, 'bot');
const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

const BINARY_EXTENSIONS = new Set(['.webp', '.png', '.jpg', '.jpeg', '.gif', '.ico']);

interface BotFileEntry {
  path: string;
  size: number;
  binary: boolean;
  category: string;
}

function classifyFile(relPath: string): string {
  if (relPath.startsWith('assets/')) return 'Assets';
  if (relPath.startsWith('scripts/')) return 'Scripts';
  if (relPath.startsWith('runners/')) return 'Runners';
  if (relPath.startsWith('src/core/')) return 'Core Engine';
  if (relPath.startsWith('src/commands/')) return 'Commands';
  if (relPath.startsWith('src/ui/')) return 'Discord UI';
  if (relPath.startsWith('src/config/')) return 'Config';
  if (relPath.startsWith('src/utils/')) return 'Utilities';
  if (relPath.startsWith('src/')) return 'Entry';
  return 'Root';
}

function listBotFiles(dir: string = BOT_DIR, base: string = BOT_DIR): BotFileEntry[] {
  if (!fs.existsSync(dir)) return [];
  const entries: BotFileEntry[] = [];
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (item.name === 'node_modules' || item.name === '.DS_Store') continue;
    const full = path.join(dir, item.name);
    if (item.isDirectory()) {
      entries.push(...listBotFiles(full, base));
    } else if (item.isFile()) {
      const rel = path.relative(base, full).replace(/\\/g, '/');
      const stat = fs.statSync(full);
      const ext = path.extname(item.name).toLowerCase();
      entries.push({
        path: rel,
        size: stat.size,
        binary: BINARY_EXTENSIONS.has(ext),
        category: classifyFile(rel),
      });
    }
  }
  entries.sort((a, b) => a.path.localeCompare(b.path));
  return entries;
}

function resolveSafeBotPath(relPath: string): string | null {
  if (!relPath || relPath.includes('\0')) return null;
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const resolved = path.resolve(BOT_DIR, normalized);
  if (resolved !== BOT_DIR && !resolved.startsWith(`${BOT_DIR}${path.sep}`)) {
    return null;
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    return null;
  }
  return resolved;
}

async function createServer() {
  const app = express();

  app.get('/api/bot-manifest', (_req, res) => {
    const files = listBotFiles();
    const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
    res.json({
      archiveName: 'shitvirtualize-discord-bot.zip',
      rootFolder: 'shitvirtualize-bot',
      fileCount: files.length,
      totalBytes,
      files,
    });
  });

  app.get('/api/bot-file', (req, res) => {
    const rel = String(req.query.path || '');
    const safePath = resolveSafeBotPath(rel);
    if (!safePath) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const ext = path.extname(safePath).toLowerCase();
    if (BINARY_EXTENSIONS.has(ext)) {
      res.setHeader('Content-Type', ext === '.webp' ? 'image/webp' : 'application/octet-stream');
      res.sendFile(safePath);
      return;
    }
    const content = fs.readFileSync(safePath, 'utf8');
    const stat = fs.statSync(safePath);
    res.json({
      path: rel.replace(/\\/g, '/').replace(/^\/+/, ''),
      size: stat.size,
      lines: content.split(/\r?\n/).length,
      content,
    });
  });

  app.get('/api/download-bot.zip', async (_req, res) => {
    try {
      const files = listBotFiles();
      const zip = new JSZip();
      const root = zip.folder('shitvirtualize-bot');
      if (!root) {
        res.status(500).json({ error: 'Could not initialize archive.' });
        return;
      }

      for (const file of files) {
        const full = resolveSafeBotPath(file.path);
        if (!full) continue;
        root.file(file.path, fs.readFileSync(full));
      }

      const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="shitvirtualize-discord-bot.zip"');
      res.setHeader('Content-Length', String(buffer.byteLength));
      res.setHeader('Cache-Control', 'no-store');
      res.end(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to package bot archive.',
      });
    }
  });

  if (isProd) {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ShitVirtualize download portal running on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
