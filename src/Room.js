// src/Room.js
import {
  DEFAULT_CATEGORIES,
  DEFAULT_LETTER_POOL,
  POINTS,
  LIMITS,
} from './constants.js';

/**
 * Normaliza texto para comparação: minúsculo, sem acento, sem espaços nas bordas.
 */
export function normalize(str) {
  return (str || '')
    .toString()
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

/**
 * Verifica se uma resposta começa com a letra da rodada (ignora acento/caixa).
 */
export function startsWithLetter(answer, letter) {
  const a = normalize(answer);
  const l = normalize(letter);
  return a.length > 0 && a.startsWith(l);
}

let ROOM_SEQ = 0;

export class Room {
  constructor(code, hostId) {
    this.code = code;
    this.hostId = hostId;
    this.id = ++ROOM_SEQ;

    /** @type {Map<string, Player>} socketId -> player */
    this.players = new Map();

    this.state = 'lobby'; // lobby | playing | reviewing | results | finished
    this.config = {
      categories: [...DEFAULT_CATEGORIES],
      roundCount: 5,
      roundTimeSec: 60,
      letterPool: [...DEFAULT_LETTER_POOL],
    };

    this.currentRound = 0;
    this.currentLetter = null;
    this.usedLetters = [];

    /** Respostas da rodada atual: Map<playerId, {category: answer}> */
    this.answers = new Map();
    /** Quem já submeteu na rodada atual */
    this.submitted = new Set();
    /** Quem deu STOP */
    this.stoppedBy = null;

    /** Contestações no review: Set de chaves "playerId::categoryIndex" */
    this.challenges = new Map(); // key -> Set<voterId>

    /** Resultado calculado da rodada (para o review/results) */
    this.roundResult = null;

    this.chat = [];
    this.roundStartedAt = null;

    // timers (gerenciados pelo GameManager, guardados aqui p/ limpeza)
    this._roundTimer = null;
    this._stopTimer = null;
  }

  // ---------- Jogadores ----------

  addPlayer(socketId, { nickname, avatar, color }) {
    const isHost = this.players.size === 0 || socketId === this.hostId;
    const player = {
      id: socketId,
      nickname: this._uniqueNick(nickname),
      avatar: avatar || '🦊',
      color: color || '#3b82f6',
      score: 0,
      roundScore: 0,
      isHost,
      connected: true,
    };
    if (isHost) this.hostId = socketId;
    this.players.set(socketId, player);
    return player;
  }

  _uniqueNick(nick) {
    let base = (nick || 'Jogador').toString().slice(0, LIMITS.NICK_MAX).trim() || 'Jogador';
    const existing = new Set([...this.players.values()].map((p) => p.nickname.toLowerCase()));
    if (!existing.has(base.toLowerCase())) return base;
    let i = 2;
    while (existing.has(`${base} ${i}`.toLowerCase())) i++;
    return `${base} ${i}`;
  }

  removePlayer(socketId) {
    const wasHost = this.hostId === socketId;
    this.players.delete(socketId);
    this.submitted.delete(socketId);
    this.answers.delete(socketId);
    // reatribui host se necessário
    if (wasHost && this.players.size > 0) {
      const next = this.players.values().next().value;
      next.isHost = true;
      this.hostId = next.id;
    }
    return { wasHost, newHostId: this.hostId };
  }

  getPlayer(socketId) {
    return this.players.get(socketId);
  }

  get playerList() {
    return [...this.players.values()];
  }

  isEmpty() {
    return this.players.size === 0;
  }

  // ---------- Configuração ----------

  updateConfig(partial) {
    const c = this.config;
    if (Array.isArray(partial.categories)) {
      const cats = partial.categories
        .map((x) => x.toString().trim())
        .filter(Boolean)
        .slice(0, LIMITS.MAX_CATEGORIES);
      if (cats.length >= LIMITS.MIN_CATEGORIES) c.categories = cats;
    }
    if (Number.isFinite(partial.roundCount)) {
      c.roundCount = clamp(partial.roundCount, LIMITS.MIN_ROUNDS, LIMITS.MAX_ROUNDS);
    }
    if (Number.isFinite(partial.roundTimeSec)) {
      c.roundTimeSec = clamp(partial.roundTimeSec, LIMITS.MIN_TIME, LIMITS.MAX_TIME);
    }
    if (Array.isArray(partial.letterPool) && partial.letterPool.length > 0) {
      c.letterPool = partial.letterPool
        .map((x) => x.toString().toUpperCase())
        .filter((x) => /^[A-Z]$/.test(x));
    }
    return c;
  }

  // ---------- Fluxo de jogo ----------

  startGame() {
    this.currentRound = 0;
    this.usedLetters = [];
    for (const p of this.players.values()) {
      p.score = 0;
      p.roundScore = 0;
    }
    return this.nextRound();
  }

  nextRound() {
    this.currentRound += 1;
    this.state = 'playing';
    this.answers = new Map();
    this.submitted = new Set();
    this.stoppedBy = null;
    this.challenges = new Map();
    this.roundResult = null;
    for (const p of this.players.values()) p.roundScore = 0;

    this.currentLetter = this._drawLetter();
    this.usedLetters.push(this.currentLetter);
    this.roundStartedAt = Date.now();

    return {
      round: this.currentRound,
      totalRounds: this.config.roundCount,
      letter: this.currentLetter,
      categories: this.config.categories,
      timeSec: this.config.roundTimeSec,
    };
  }

  _drawLetter() {
    const pool = this.config.letterPool.filter((l) => !this.usedLetters.includes(l));
    const source = pool.length > 0 ? pool : this.config.letterPool;
    return source[Math.floor(Math.random() * source.length)];
  }

  /** Registra respostas de um jogador (sem finalizar a rodada). */
  setAnswers(socketId, answersObj) {
    if (this.state !== 'playing') return false;
    const clean = {};
    this.config.categories.forEach((_, idx) => {
      const val = (answersObj && answersObj[idx] != null) ? answersObj[idx].toString() : '';
      clean[idx] = val.slice(0, 60);
    });
    this.answers.set(socketId, clean);
    return true;
  }

  /** Marca jogador como tendo submetido (autostop ou fim do tempo). */
  markSubmitted(socketId, answersObj) {
    if (answersObj) this.setAnswers(socketId, answersObj);
    this.submitted.add(socketId);
    return this.allSubmitted();
  }

  allSubmitted() {
    const active = this.playerList.filter((p) => p.connected);
    return active.length > 0 && active.every((p) => this.submitted.has(p.id));
  }

  /** Jogador deu STOP. */
  callStop(socketId, answersObj) {
    if (this.state !== 'playing' || this.stoppedBy) return false;
    this.stoppedBy = socketId;
    this.markSubmitted(socketId, answersObj);
    return true;
  }

  /** Finaliza a fase de respostas e calcula a pontuação preliminar. */
  endRound() {
    this.state = 'reviewing';
    this.roundResult = this._computeScores();
    return this.roundResult;
  }

  /**
   * Calcula pontuação:
   * - resposta vazia ou que não começa com a letra => 0 (inválida)
   * - válida + única => 100
   * - válida + repetida => 50
   * - contestada pela maioria dos OUTROS jogadores => 0
   */
  _computeScores() {
    const letter = this.currentLetter;
    const cats = this.config.categories;
    const players = this.playerList;
    const voterCount = players.length;

    // estrutura: result[category][playerId] = { answer, valid, points, reason, duplicated, challenged }
    const breakdown = cats.map((cat, idx) => {
      // Coleta respostas normalizadas válidas por letra
      const entries = players.map((p) => {
        const raw = (this.answers.get(p.id) || {})[idx] || '';
        const validByLetter = startsWithLetter(raw, letter);
        return { playerId: p.id, raw, norm: normalize(raw), validByLetter };
      });

      // Contagem de duplicatas entre respostas válidas por letra
      const counts = {};
      for (const e of entries) {
        if (e.validByLetter && e.norm) counts[e.norm] = (counts[e.norm] || 0) + 1;
      }

      const cells = {};
      for (const e of entries) {
        const key = `${e.playerId}::${idx}`;
        const challengeVotes = this.challenges.get(key)?.size || 0;
        // maioria dos OUTROS jogadores (exclui o dono da resposta)
        const majority = challengeVotes > (voterCount - 1) / 2;

        let valid = e.validByLetter && e.norm.length > 0;
        let duplicated = valid && counts[e.norm] > 1;
        let challenged = false;
        let points = 0;
        let reason = '';

        if (!e.raw.trim()) {
          reason = 'vazio';
        } else if (!e.validByLetter) {
          reason = `não começa com ${letter}`;
        } else if (majority) {
          valid = false;
          challenged = true;
          reason = 'contestado';
        } else if (duplicated) {
          points = POINTS.DUPLICATE;
          reason = 'repetida';
        } else {
          points = POINTS.UNIQUE;
          reason = 'única';
        }

        cells[e.playerId] = {
          answer: e.raw,
          valid: points > 0,
          points,
          reason,
          duplicated,
          challenged,
          challengeVotes,
        };
      }
      return { category: cat, index: idx, cells };
    });

    // Soma por jogador
    const roundScores = {};
    for (const p of players) roundScores[p.id] = 0;
    for (const row of breakdown) {
      for (const pid of Object.keys(row.cells)) {
        roundScores[pid] += row.cells[pid].points;
      }
    }

    return { letter, breakdown, roundScores };
  }

  /** Alterna contestação de um jogador sobre uma resposta. Recalcula. */
  toggleChallenge(voterId, targetPlayerId, categoryIndex) {
    if (this.state !== 'reviewing') return null;
    if (voterId === targetPlayerId) return null; // não pode contestar a própria
    const key = `${targetPlayerId}::${categoryIndex}`;
    if (!this.challenges.has(key)) this.challenges.set(key, new Set());
    const set = this.challenges.get(key);
    if (set.has(voterId)) set.delete(voterId);
    else set.add(voterId);
    this.roundResult = this._computeScores();
    return this.roundResult;
  }

  /** Confirma a pontuação da rodada e soma ao total. */
  finalizeRound() {
    if (!this.roundResult) this.roundResult = this._computeScores();
    const { roundScores } = this.roundResult;
    for (const p of this.players.values()) {
      p.roundScore = roundScores[p.id] || 0;
      p.score += p.roundScore;
    }
    this.state = 'results';

    const isLast = this.currentRound >= this.config.roundCount;
    return {
      roundScores,
      ranking: this.ranking(),
      isLastRound: isLast,
      round: this.currentRound,
      totalRounds: this.config.roundCount,
    };
  }

  finishGame() {
    this.state = 'finished';
    return { ranking: this.ranking() };
  }

  resetToLobby() {
    this.state = 'lobby';
    this.currentRound = 0;
    this.currentLetter = null;
    this.usedLetters = [];
    this.answers = new Map();
    this.submitted = new Set();
    this.stoppedBy = null;
    this.challenges = new Map();
    this.roundResult = null;
    for (const p of this.players.values()) {
      p.score = 0;
      p.roundScore = 0;
    }
  }

  ranking() {
    return this.playerList
      .map((p) => ({
        id: p.id,
        nickname: p.nickname,
        avatar: p.avatar,
        color: p.color,
        score: p.score,
        roundScore: p.roundScore,
      }))
      .sort((a, b) => b.score - a.score);
  }

  // ---------- Chat ----------

  addChat(socketId, text) {
    const player = this.players.get(socketId);
    if (!player) return null;
    const msg = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      playerId: socketId,
      nickname: player.nickname,
      avatar: player.avatar,
      color: player.color,
      text: text.toString().slice(0, LIMITS.CHAT_MAX),
      ts: Date.now(),
    };
    this.chat.push(msg);
    if (this.chat.length > 100) this.chat.shift();
    return msg;
  }

  // ---------- Serialização para o cliente ----------

  toState() {
    return {
      code: this.code,
      hostId: this.hostId,
      state: this.state,
      config: this.config,
      currentRound: this.currentRound,
      totalRounds: this.config.roundCount,
      currentLetter: this.currentLetter,
      players: this.playerList.map((p) => ({
        id: p.id,
        nickname: p.nickname,
        avatar: p.avatar,
        color: p.color,
        score: p.score,
        roundScore: p.roundScore,
        isHost: p.isHost,
        connected: p.connected,
        submitted: this.submitted.has(p.id),
      })),
    };
  }
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, Math.round(n)));
}
