import { Room, normalize, startsWithLetter } from './src/Room.js';

let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; } else { fail++; console.log('  ✗ FALHOU:', msg); } }

// normalize
ok(normalize('Água') === 'agua', 'normalize remove acento');
ok(startsWithLetter('Águia', 'A'), 'startsWithLetter ignora acento');
ok(!startsWithLetter('Bola', 'A'), 'startsWithLetter rejeita letra errada');
ok(!startsWithLetter('', 'A'), 'startsWithLetter rejeita vazio');

// Sala + jogadores
const room = new Room('TEST1', 'p1');
const a = room.addPlayer('p1', { nickname: 'Alice', avatar: '🦊', color: '#ef4444' });
const b = room.addPlayer('p2', { nickname: 'Bob', avatar: '🐼', color: '#22c55e' });
const c = room.addPlayer('p3', { nickname: 'Alice', avatar: '🐧', color: '#3b82f6' });
ok(a.isHost === true, 'primeiro jogador é host');
ok(b.isHost === false, 'segundo não é host');
ok(c.nickname === 'Alice 2', 'nick duplicado vira Alice 2');
ok(room.players.size === 3, '3 jogadores');

// Config
room.updateConfig({ categories: ['Nome', 'Animal', 'Cor'], roundCount: 3, roundTimeSec: 45 });
ok(room.config.categories.length === 3, 'config categorias');
ok(room.config.roundCount === 3, 'config rounds');

// Forçar letra A para teste determinístico
room.config.letterPool = ['A'];
const info = room.startGame();
ok(info.letter === 'A', 'sorteia letra A');
ok(room.state === 'playing', 'estado playing');

// Respostas: 
// Nome: Alice="Ana"(única), Bob="Ana"(dup), Alice2="Bruno"(letra errada)
// Animal: Alice="Arara"(única), Bob=""(vazio), Alice2="Avestruz"(única)
// Cor: Alice="Azul"(dup), Bob="Azul"(dup), Alice2="Amarelo"(única)
room.setAnswers('p1', { 0: 'Ana', 1: 'Arara', 2: 'Azul' });
room.setAnswers('p2', { 0: 'Ana', 1: '', 2: 'Azul' });
room.setAnswers('p3', { 0: 'Bruno', 1: 'Avestruz', 2: 'Amarelo' });
room.markSubmitted('p1'); room.markSubmitted('p2'); room.markSubmitted('p3');
ok(room.allSubmitted(), 'todos submeteram');

const result = room.endRound();
const rs = result.roundScores;
// Alice(p1): Ana(dup=50) + Arara(unica=100) + Azul(dup=50) = 200
// Bob(p2): Ana(dup=50) + vazio(0) + Azul(dup=50) = 100
// Alice2(p3): Bruno(letra errada=0) + Avestruz(unica=100) + Amarelo(unica=100) = 200
ok(rs['p1'] === 200, `Alice deveria ter 200, teve ${rs['p1']}`);
ok(rs['p2'] === 100, `Bob deveria ter 100, teve ${rs['p2']}`);
ok(rs['p3'] === 200, `Alice2 deveria ter 200, teve ${rs['p3']}`);

// Contestação: p1 e p2 contestam o "Avestruz" do p3 (maioria de 2 entre os outros 2 -> inválido)
room.toggleChallenge('p1', 'p3', 1);
const afterChallenge = room.toggleChallenge('p2', 'p3', 1);
// agora p3: Avestruz contestado(0) + Amarelo(100) + Bruno(0) = 100
ok(afterChallenge.roundScores['p3'] === 100, `p3 após contestação deveria ter 100, teve ${afterChallenge.roundScores['p3']}`);

// Finalizar rodada soma ao total
const fin = room.finalizeRound();
ok(room.getPlayer('p1').score === 200, 'total p1 = 200');
ok(room.getPlayer('p3').score === 100, 'total p3 = 100 (pós contestação)');
ok(fin.isLastRound === false, 'não é última rodada (1 de 3)');

// Ranking ordenado
const rank = room.ranking();
ok(rank[0].id === 'p1', 'ranking lidera p1');

// Chat
const msg = room.addChat('p1', 'oi pessoal');
ok(msg && msg.text === 'oi pessoal', 'chat adiciona mensagem');

// Remover host reatribui
const rm = room.removePlayer('p1');
ok(rm.wasHost === true, 'p1 era host');
ok(room.getPlayer(room.hostId).isHost === true, 'novo host marcado');

console.log(`\n${fail === 0 ? '✅' : '❌'} Testes: ${pass} passaram, ${fail} falharam`);
process.exit(fail === 0 ? 0 : 1);
