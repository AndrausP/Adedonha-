// server.js
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

import { GameManager } from './src/GameManager.js';
import { LIMITS, AVATARS, COLORS, SUGGESTED_CATEGORIES } from './src/constants.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: '*' },
});

const PORT = process.env.PORT || 3000;
const gm = new GameManager();

// ---------- Estáticos ----------
app.use(express.static(join(__dirname, 'public')));

app.get('/api/meta', (_req, res) => {
  res.json({
    avatars: AVATARS,
    colors: COLORS,
    suggestedCategories: SUGGESTED_CATEGORIES,
    limits: LIMITS,
    stats: gm.stats,
  });
});

app.get('/api/health', (_req, res) => res.json({ ok: true, ...gm.stats }));

// ---------- Helpers ----------
function emitRoom(room, event, payload) {
  io.to(room.code).emit(event, payload);
}

function broadcastState(room) {
  emitRoom(room, 'room:state', room.toState());
}

function clearRoundTimers(room) {
  if (room._roundTimer) { clearTimeout(room._roundTimer); room._roundTimer = null; }
  if (room._stopTimer) { clearTimeout(room._stopTimer); room._stopTimer = null; }
}

/** Finaliza a rodada (tempo esgotou, stop countdown acabou, ou todos enviaram). */
function endRound(room) {
  if (room.state !== 'playing') return;
  clearRoundTimers(room);
  const result = room.endRound();
  emitRoom(room, 'round:review', {
    letter: room.currentLetter,
    categories: room.config.categories,
    breakdown: result.breakdown,
    roundScores: result.roundScores,
    players: room.playerList.map((p) => ({
      id: p.id, nickname: p.nickname, avatar: p.avatar, color: p.color,
    })),
    round: room.currentRound,
    totalRounds: room.config.roundCount,
  });
  broadcastState(room);
}

/** Inicia o timer principal da rodada. */
function startRoundTimer(room) {
  clearRoundTimers(room);
  room._roundTimer = setTimeout(() => endRound(room), room.config.roundTimeSec * 1000 + 500);
}

// ---------- Socket.IO ----------
io.on('connection', (socket) => {
  // ----- Criar sala -----
  socket.on('room:create', (profile, cb) => {
    try {
      const { room, player } = gm.createRoom(socket.id, sanitizeProfile(profile));
      socket.join(room.code);
      cb?.({ ok: true, code: room.code, you: player.id, state: room.toState() });
      socket.emit('chat:history', room.chat);
      broadcastState(room);
    } catch (e) {
      cb?.({ ok: false, error: 'Erro ao criar sala.' });
    }
  });

  // ----- Entrar em sala -----
  socket.on('room:join', ({ code, profile } = {}, cb) => {
    const result = gm.joinRoom(socket.id, code, sanitizeProfile(profile));
    if (result.error) { cb?.({ ok: false, error: result.error }); return; }
    const { room, player } = result;
    socket.join(room.code);
    cb?.({ ok: true, code: room.code, you: player.id, state: room.toState() });
    socket.emit('chat:history', room.chat);
    emitRoom(room, 'system:message', `${player.nickname} entrou na sala.`);
    broadcastState(room);
  });

  // ----- Atualizar configuração (host) -----
  socket.on('room:config', (partial, cb) => {
    const room = gm.getRoomBySocket(socket.id);
    if (!room) return cb?.({ ok: false });
    if (room.hostId !== socket.id) return cb?.({ ok: false, error: 'Só o host configura.' });
    if (room.state !== 'lobby') return cb?.({ ok: false });
    // sanitiza números vindos como string
    const p = { ...partial };
    if (p.roundCount != null) p.roundCount = Number(p.roundCount);
    if (p.roundTimeSec != null) p.roundTimeSec = Number(p.roundTimeSec);
    room.updateConfig(p);
    emitRoom(room, 'room:config', room.config);
    broadcastState(room);
    cb?.({ ok: true });
  });

  // ----- Atualizar perfil no lobby -----
  socket.on('player:update', (profile) => {
    const room = gm.getRoomBySocket(socket.id);
    if (!room || room.state !== 'lobby') return;
    const player = room.getPlayer(socket.id);
    if (!player) return;
    const clean = sanitizeProfile(profile);
    player.avatar = clean.avatar;
    player.color = clean.color;
    broadcastState(room);
  });

  // ----- Iniciar jogo (host) -----
  socket.on('game:start', (cb) => {
    const room = gm.getRoomBySocket(socket.id);
    if (!room) return cb?.({ ok: false });
    if (room.hostId !== socket.id) return cb?.({ ok: false, error: 'Só o host inicia.' });
    if (room.players.size < 1) return cb?.({ ok: false, error: 'Sem jogadores.' });
    const info = room.startGame();
    emitRoom(room, 'round:start', info);
    broadcastState(room);
    startRoundTimer(room);
    cb?.({ ok: true });
  });

  // ----- Sincronizar respostas (digitação ao vivo, opcional) -----
  socket.on('round:answers', (answers) => {
    const room = gm.getRoomBySocket(socket.id);
    if (!room) return;
    room.setAnswers(socket.id, answers);
  });

  // ----- STOP! -----
  socket.on('round:stop', (answers, cb) => {
    const room = gm.getRoomBySocket(socket.id);
    if (!room || room.state !== 'playing') return cb?.({ ok: false });
    const ok = room.callStop(socket.id, answers);
    if (!ok) return cb?.({ ok: false });
    const player = room.getPlayer(socket.id);
    emitRoom(room, 'round:stopped', {
      by: player?.nickname || 'Alguém',
      byId: socket.id,
      countdown: LIMITS.STOP_COUNTDOWN,
    });
    cb?.({ ok: true });

    // dá X segundos pros outros, depois encerra
    clearRoundTimers(room);
    room._stopTimer = setTimeout(() => endRound(room), LIMITS.STOP_COUNTDOWN * 1000 + 300);
  });

  // ----- Submeter respostas (fim do tempo no cliente) -----
  socket.on('round:submit', (answers, cb) => {
    const room = gm.getRoomBySocket(socket.id);
    if (!room || room.state !== 'playing') return cb?.({ ok: false });
    const all = room.markSubmitted(socket.id, answers);
    broadcastState(room);
    cb?.({ ok: true });
    if (all) endRound(room);
  });

  // ----- Contestar resposta no review -----
  socket.on('review:challenge', ({ targetId, categoryIndex } = {}) => {
    const room = gm.getRoomBySocket(socket.id);
    if (!room || room.state !== 'reviewing') return;
    const result = room.toggleChallenge(socket.id, targetId, Number(categoryIndex));
    if (!result) return;
    emitRoom(room, 'review:update', {
      breakdown: result.breakdown,
      roundScores: result.roundScores,
    });
  });

  // ----- Confirmar pontuação da rodada (host) -----
  socket.on('review:confirm', (cb) => {
    const room = gm.getRoomBySocket(socket.id);
    if (!room) return cb?.({ ok: false });
    if (room.hostId !== socket.id) return cb?.({ ok: false, error: 'Só o host confirma.' });
    if (room.state !== 'reviewing') return cb?.({ ok: false });
    const res = room.finalizeRound();
    emitRoom(room, 'round:results', res);
    broadcastState(room);
    cb?.({ ok: true });
  });

  // ----- Próxima rodada (host) -----
  socket.on('game:next', (cb) => {
    const room = gm.getRoomBySocket(socket.id);
    if (!room) return cb?.({ ok: false });
    if (room.hostId !== socket.id) return cb?.({ ok: false, error: 'Só o host avança.' });
    if (room.currentRound >= room.config.roundCount) {
      const fin = room.finishGame();
      emitRoom(room, 'game:over', fin);
      broadcastState(room);
      return cb?.({ ok: true, finished: true });
    }
    const info = room.nextRound();
    emitRoom(room, 'round:start', info);
    broadcastState(room);
    startRoundTimer(room);
    cb?.({ ok: true });
  });

  // ----- Jogar de novo (host) -> volta ao lobby -----
  socket.on('game:again', (cb) => {
    const room = gm.getRoomBySocket(socket.id);
    if (!room) return cb?.({ ok: false });
    if (room.hostId !== socket.id) return cb?.({ ok: false, error: 'Só o host reinicia.' });
    clearRoundTimers(room);
    room.resetToLobby();
    emitRoom(room, 'game:lobby', room.toState());
    broadcastState(room);
    cb?.({ ok: true });
  });

  // ----- Chat -----
  socket.on('chat:send', (text) => {
    const room = gm.getRoomBySocket(socket.id);
    if (!room || !text || !text.toString().trim()) return;
    const msg = room.addChat(socket.id, text);
    if (msg) emitRoom(room, 'chat:message', msg);
  });

  // ----- Sair manualmente -----
  socket.on('room:leave', () => {
    handleLeave(socket);
  });

  // ----- Desconexão -----
  socket.on('disconnect', () => {
    handleLeave(socket);
  });
});

function handleLeave(socket) {
  const room = gm.getRoomBySocket(socket.id);
  const nick = room?.getPlayer(socket.id)?.nickname;
  const result = gm.leave(socket.id);
  socket.leave?.(result?.code);
  if (!result || result.deleted || !result.room) return;
  const r = result.room;
  if (nick) emitRoom(r, 'system:message', `${nick} saiu da sala.`);
  // se o host mudou, avisa
  if (result.wasHost) {
    emitRoom(r, 'system:message', `${r.getPlayer(r.hostId)?.nickname || 'Alguém'} agora é o host.`);
  }
  // se estava numa partida e ficou todo mundo pronto, encerra a rodada
  if (r.state === 'playing' && r.allSubmitted()) endRound(r);
  broadcastState(r);
}

function sanitizeProfile(p = {}) {
  const nickname = (p.nickname || 'Jogador').toString().slice(0, LIMITS.NICK_MAX);
  const avatar = AVATARS.includes(p.avatar) ? p.avatar : AVATARS[0];
  const color = COLORS.includes(p.color) ? p.color : COLORS[5];
  return { nickname, avatar, color };
}

httpServer.listen(PORT, () => {
  console.log(`🎯 Adedonha Online rodando em http://localhost:${PORT}`);
});
