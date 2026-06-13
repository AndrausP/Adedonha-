// src/GameManager.js
import { Room } from './Room.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem I/O/0/1 (confusão visual)

export class GameManager {
  constructor() {
    /** @type {Map<string, Room>} code -> Room */
    this.rooms = new Map();
    /** @type {Map<string, string>} socketId -> roomCode */
    this.playerRoom = new Map();
  }

  generateCode() {
    let code;
    do {
      code = Array.from({ length: 5 }, () =>
        CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]
      ).join('');
    } while (this.rooms.has(code));
    return code;
  }

  createRoom(hostSocketId, profile) {
    const code = this.generateCode();
    const room = new Room(code, hostSocketId);
    const player = room.addPlayer(hostSocketId, profile);
    this.rooms.set(code, room);
    this.playerRoom.set(hostSocketId, code);
    return { room, player };
  }

  joinRoom(socketId, code, profile) {
    code = (code || '').toUpperCase().trim();
    const room = this.rooms.get(code);
    if (!room) return { error: 'Sala não encontrada. Confira o código.' };
    if (room.players.size >= 12) return { error: 'Sala cheia (máx. 12 jogadores).' };
    if (room.state !== 'lobby') {
      return { error: 'A partida já começou. Aguarde terminar.' };
    }
    const player = room.addPlayer(socketId, profile);
    this.playerRoom.set(socketId, code);
    return { room, player };
  }

  getRoom(code) {
    return this.rooms.get((code || '').toUpperCase());
  }

  getRoomBySocket(socketId) {
    const code = this.playerRoom.get(socketId);
    return code ? this.rooms.get(code) : null;
  }

  leave(socketId) {
    const code = this.playerRoom.get(socketId);
    if (!code) return null;
    const room = this.rooms.get(code);
    this.playerRoom.delete(socketId);
    if (!room) return null;
    const info = room.removePlayer(socketId);
    if (room.isEmpty()) {
      this._clearTimers(room);
      this.rooms.delete(code);
      return { room: null, code, deleted: true };
    }
    return { room, code, deleted: false, ...info };
  }

  _clearTimers(room) {
    if (room._roundTimer) clearTimeout(room._roundTimer);
    if (room._stopTimer) clearTimeout(room._stopTimer);
    room._roundTimer = null;
    room._stopTimer = null;
  }

  get stats() {
    return {
      rooms: this.rooms.size,
      players: this.playerRoom.size,
    };
  }
}
