import { io } from 'socket.io-client';
import { spawn } from 'child_process';

const PORT = 3999;
const server = spawn('node', ['server.js'], { env: { ...process.env, PORT }, stdio: 'pipe' });
await new Promise((r) => {
  server.stdout.on('data', (d) => { if (d.toString().includes('rodando')) r(); });
});

const URL = `http://localhost:${PORT}`;
function connect() { return io(URL, { transports: ['websocket'] }); }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log('  ✗', m)); };

try {
  const host = connect();
  const guest = connect();
  await wait(300);

  // Criar sala
  const created = await new Promise((res) =>
    host.emit('room:create', { nickname: 'Host', avatar: '🦊', color: '#ef4444' }, res));
  ok(created.ok && created.code?.length === 5, 'sala criada com código de 5 chars');
  const code = created.code;

  // Guest entra
  const joined = await new Promise((res) =>
    guest.emit('room:join', { code, profile: { nickname: 'Guest', avatar: '🐼', color: '#22c55e' } }, res));
  ok(joined.ok, 'guest entrou na sala');
  ok(joined.state.players.length === 2, 'sala com 2 jogadores');

  // Host configura: 1 rodada, letra fixa A (via config letterPool), tempo curto
  await new Promise((res) => host.emit('room:config', {
    categories: ['Nome', 'Animal'], roundCount: 1, roundTimeSec: 30, letterPool: ['A'],
  }, res));

  // Listener de início de rodada
  let roundInfo = null;
  host.on('round:start', (i) => { roundInfo = i; });
  let reviewData = null;
  host.on('round:review', (d) => { reviewData = d; });
  let resultsData = null;
  host.on('round:results', (d) => { resultsData = d; });

  // chat
  let chatGot = null;
  guest.on('chat:message', (m) => { chatGot = m; });
  host.emit('chat:send', 'salve');
  await wait(150);
  ok(chatGot?.text === 'salve', 'chat entregue ao outro jogador');

  // Iniciar jogo
  const started = await new Promise((res) => host.emit('game:start', res));
  ok(started.ok, 'jogo iniciado');
  await wait(200);
  ok(roundInfo?.letter === 'A', 'rodada começou com letra A');

  // Respostas e STOP
  host.emit('round:answers', { 0: 'Ana', 1: 'Arara' });
  const stop = await new Promise((res) => guest.emit('round:stop', { 0: 'Ana', 1: 'Abelha' }, res));
  ok(stop.ok, 'guest deu STOP');

  // host submete após stop
  host.emit('round:submit', { 0: 'Ana', 1: 'Arara' });

  // espera o countdown do stop (10s + margem)
  await wait(11000);
  ok(reviewData !== null, 'review chegou após countdown');
  // Nome: Ana/Ana => ambos 50. Animal: Arara(unica=100), Abelha(unica=100)
  ok(reviewData.roundScores, 'review tem placar');

  // Host confirma pontuação
  const confirm = await new Promise((res) => host.emit('review:confirm', res));
  ok(confirm.ok, 'host confirmou pontuação');
  await wait(200);
  ok(resultsData?.isLastRound === true, 'era a última rodada');
  ok(resultsData?.ranking?.length === 2, 'ranking final com 2 jogadores');

  host.close(); guest.close();
} catch (e) {
  fail++; console.log('  ✗ EXCEÇÃO:', e.message);
}

console.log(`\n${fail === 0 ? '✅' : '❌'} Integração: ${pass} passaram, ${fail} falharam`);
server.kill('SIGKILL');
process.exit(fail === 0 ? 0 : 1);
