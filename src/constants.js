// src/constants.js
// Configurações base da Adedonha.

// Categorias padrão (PT-BR). O host pode adicionar/remover na sala.
export const DEFAULT_CATEGORIES = [
  'Nome',
  'Animal',
  'Cidade ou País',
  'Cor',
  'Comida',
  'Objeto',
  'Profissão',
  'Marca',
  'Filme ou Série',
  'Parte do corpo',
];

// Lista extra de categorias que o host pode escolher rapidamente.
export const SUGGESTED_CATEGORIES = [
  'Nome', 'Animal', 'Cidade ou País', 'Cor', 'Comida', 'Objeto',
  'Profissão', 'Marca', 'Filme ou Série', 'Parte do corpo', 'Fruta',
  'Carro', 'Esporte', 'Banda ou Cantor', 'Personagem', 'Jogo',
  'Verbo', 'Adjetivo', 'Bebida', 'Flor', 'Time de Futebol', 'Doença',
  'Eletrodoméstico', 'Instrumento Musical', 'Super-herói', 'CEP (sigla)',
];

// Letras usadas no sorteio. Por padrão removemos K, W, Y (raras em PT-BR).
export const DEFAULT_LETTER_POOL = 'ABCDEFGHIJLMNOPQRSTUV'.split('');

// Todas as letras (caso o host queira incluir as difíceis).
export const FULL_LETTER_POOL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

// Pontuação clássica.
export const POINTS = {
  UNIQUE: 100,     // resposta válida e única
  DUPLICATE: 50,   // resposta válida mas repetida por outro jogador
  INVALID: 0,      // resposta inválida, vazia ou que não começa com a letra
};

// Avatares disponíveis (emojis).
export const AVATARS = [
  '🦊', '🐼', '🐧', '🦁', '🐸', '🐵', '🦉', '🐙',
  '🦄', '🐲', '🦖', '👽', '🤖', '🎃', '👾', '🐝',
  '🐺', '🦅', '🐯', '🦝',
];

// Cores de jogador.
export const COLORS = [
  '#ef4444', '#f97316', '#eab308', '#22c55e', '#14b8a6',
  '#3b82f6', '#8b5cf6', '#ec4899', '#f43f5e', '#06b6d4',
];

// Limites de configuração.
export const LIMITS = {
  MIN_ROUNDS: 1,
  MAX_ROUNDS: 20,
  MIN_TIME: 20,
  MAX_TIME: 300,
  MIN_CATEGORIES: 2,
  MAX_CATEGORIES: 16,
  MAX_PLAYERS: 12,
  NICK_MAX: 16,
  CHAT_MAX: 240,
  STOP_COUNTDOWN: 10, // segundos que os outros têm após alguém dar STOP
};
