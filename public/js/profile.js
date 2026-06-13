// public/js/profile.js
// Perfil e estatísticas do jogador, persistidos no navegador.

const PROFILE_KEY = 'adedonha:profile';
const STATS_KEY = 'adedonha:stats';

const DEFAULT_STATS = {
  gamesPlayed: 0,
  wins: 0,
  totalPoints: 0,
  bestRoundScore: 0,
  roundsPlayed: 0,
};

const Profile = {
  load() {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return { nickname: '', avatar: null, color: null };
  },

  save(profile) {
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    } catch (_) {}
  },

  loadStats() {
    try {
      const raw = localStorage.getItem(STATS_KEY);
      if (raw) return { ...DEFAULT_STATS, ...JSON.parse(raw) };
    } catch (_) {}
    return { ...DEFAULT_STATS };
  },

  saveStats(stats) {
    try {
      localStorage.setItem(STATS_KEY, JSON.stringify(stats));
    } catch (_) {}
  },

  /**
   * Registra o fim de uma partida.
   * @param {object} opts { won: boolean, myTotalPoints: number, rounds: number }
   */
  recordGame({ won, myTotalPoints, rounds }) {
    const s = this.loadStats();
    s.gamesPlayed += 1;
    if (won) s.wins += 1;
    s.totalPoints += myTotalPoints || 0;
    s.roundsPlayed += rounds || 0;
    this.saveStats(s);
    return s;
  },

  recordRoundScore(score) {
    const s = this.loadStats();
    if (score > s.bestRoundScore) {
      s.bestRoundScore = score;
      this.saveStats(s);
    }
    return s;
  },
};

window.Profile = Profile;
