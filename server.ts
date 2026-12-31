import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, type WebSocket } from 'ws';
import { RoomManager, type SocketIdentity } from './server/roomManager.ts';
import type { WSClientMessage } from './src/engine/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT ?? 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  const roomManager = new RoomManager();

  // Lightweight REST endpoints for health checks & invite link lookup
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: Date.now() });
  });

  app.get('/api/rooms/:inviteCode', (req, res) => {
    const room = roomManager.getRoomSummaryByCode(req.params.inviteCode);
    if (!room) {
      res.status(404).json({ ok: false, error: 'Room not found' });
      return;
    }
    res.json({ ok: true, room });
  });

  // Mount Vite middleware in development, static dist in production
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });

  wss.on('connection', (ws: WebSocket) => {
    let identity: SocketIdentity | null = null;

    ws.on('message', (raw) => {
      let msg: WSClientMessage;
      try {
        const parsed = JSON.parse(raw.toString());
        if (!parsed || typeof parsed !== 'object' || typeof parsed.type !== 'string') return;
        msg = parsed as WSClientMessage;
      } catch {
        return;
      }

      switch (msg.type) {
        case 'ping':
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({ type: 'pong', serverTime: Date.now() }));
          }
          break;

        case 'create_room':
          if (identity) roomManager.leaveRoom(identity);
          identity = roomManager.createRoom(ws, msg);
          break;

        case 'join_room': {
          if (identity) roomManager.leaveRoom(identity);
          const joined = roomManager.joinRoom(ws, msg);
          if (joined) identity = joined;
          break;
        }

        case 'reconnect_room': {
          const restored = roomManager.reconnectRoom(ws, msg);
          if (restored) identity = restored;
          break;
        }

        case 'update_room_settings':
          if (identity) {
            roomManager.updateRoomSettings(
              identity,
              msg.mode,
              msg.playerCount,
              msg.turnDurationSec,
              msg.ruleSet
            );
          }
          break;

        case 'start_room_game':
          if (identity) {
            roomManager.startRoomGame(identity, Boolean(msg.allowPartialWithBots), msg.botDifficulty);
          }
          break;

        case 'leave_room':
          if (identity) {
            roomManager.leaveRoom(identity);
            identity = null;
          }
          break;

        case 'cancel_room':
          if (identity) {
            roomManager.cancelRoom(identity);
            identity = null;
          }
          break;

        case 'game_roll_dice':
          if (identity) {
            roomManager.handleGameAction(identity, {
              type: 'roll',
              actionId: String(msg.actionId ?? ''),
              expectedVersion: Number(msg.expectedVersion ?? -1),
            });
          }
          break;

        case 'game_choose_move':
          if (identity) {
            roomManager.handleGameAction(identity, {
              type: 'choose_move',
              actionId: String(msg.actionId ?? ''),
              expectedVersion: Number(msg.expectedVersion ?? -1),
            });
          }
          break;

        case 'game_choose_roll_again':
          if (identity) {
            roomManager.handleGameAction(identity, {
              type: 'choose_roll_again',
              actionId: String(msg.actionId ?? ''),
              expectedVersion: Number(msg.expectedVersion ?? -1),
            });
          }
          break;

        case 'game_move_token':
          if (identity) {
            roomManager.handleGameAction(identity, {
              type: 'move',
              actionId: String(msg.actionId ?? ''),
              expectedVersion: Number(msg.expectedVersion ?? -1),
              tokenId: Number(msg.tokenId),
              rollId: typeof msg.rollId === 'string' ? msg.rollId : undefined,
            });
          }
          break;

        case 'game_ack_triple_six':
          if (identity) {
            roomManager.handleGameAction(identity, {
              type: 'ack_triple_six',
              actionId: String(msg.actionId ?? ''),
              expectedVersion: Number(msg.expectedVersion ?? -1),
            });
          }
          break;

        case 'game_rematch':
          if (identity) roomManager.rematchRoom(identity);
          break;

        case 'update_player_skins':
          if (identity) {
            roomManager.updateSkins(identity, msg.diceSkinId, msg.tokenSkinId);
          }
          break;

        case 'set_auto_play':
          if (identity) {
            roomManager.setAutoPlay(identity, Boolean(msg.enabled));
          }
          break;

        case 'chat_emoji':
          if (identity) roomManager.sendEmoji(identity, msg.emoji);
          break;
      }
    });

    ws.on('close', () => {
      roomManager.handleSocketDisconnect(ws, identity);
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`LUDO ENGINE server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
