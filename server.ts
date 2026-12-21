import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import apiRouter from './server/routes/api';
import { SERVER_CONFIG } from './server/config';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  // Security headers (iframe-compatible for AI Studio preview)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Large JSON limit strictly for transient WAV audio buffers passed into the ephemeral FFmpeg renderer
  app.use(express.json({ limit: '60mb' }));

  // Mount REST API routes
  app.use('/api', apiRouter);

  if (SERVER_CONFIG.nodeEnv !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(SERVER_CONFIG.port, '0.0.0.0', () => {
    console.log(`CreatorForge AI server listening on http://localhost:${SERVER_CONFIG.port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CreatorForge AI server:', err);
  process.exit(1);
});
