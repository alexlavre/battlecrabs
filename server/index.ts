import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import { GameServer } from './gameServer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const app = express();

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, game: 'battlecrabs' });
});

// Serve built Vite frontend when available (works both from tsx and compiled dist-server)
const distCandidates = [
  path.resolve(__dirname, '../dist'),
  path.resolve(__dirname, '../../dist'),
];
const distDir = distCandidates.find((p) => fs.existsSync(path.join(p, 'index.html')));

if (distDir) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

const server = http.createServer(app);
// 64KB cap: game messages are tiny and WebRTC SDP offers are a few
// KB; anything bigger is abuse or a bug, and ws drops the socket.
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
const gameServer = new GameServer();

wss.on('connection', (ws) => {
  gameServer.handleConnection(ws);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`BattleCrabs server listening on http://0.0.0.0:${PORT}`);
});
