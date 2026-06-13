// public/js/app.js
// Lógica principal do cliente Adedonha Online.

(() => {
  'use strict';

  const socket = io({ transports: ['websocket', 'polling'] });

  const State = {
    you: null,
    profile: Profile.load(),
    meta: { avatars: [], colors: [], suggestedCategories: [], limits: {} },
    room: null,
    isHost: false,
    categories: [],
    letter: null,
    roundEnded: false,
    answers: {},
    stopped: false,
    review: null,
    timer: { id: null, remaining: 0, total: 0, mode: 'round' },
    chat: [],
  };

  // ---------- Utils ----------
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);
  const esc = (s) => (s ?? '').toString()
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#039;');

  let toastTimer;
  function toast(msg, isError = false) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.toggle('error', isError);
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  function showScreen(id) {
    $$('.screen').forEach((s) => s.classList.remove('active'));
    $('#' + id).classList.add('active');
    window.scrollTo(0, 0);
  }

  function setHostMode(isHost) {
    State.isHost = isHost;
    document.body.classList.toggle('is-host', isHost);
    document.body.classList.toggle('not-host', !isHost);
  }

  const CIRC = 327; // circunferência do anel do timer (2π·52)

  // =========================================================
  // INICIALIZAÇÃO
  // =========================================================
  async function init() {
    try {
      const res = await fetch('/api/meta');
      State.meta = await res.json();
    } catch (_) {
      toast('Erro ao conectar ao servidor.', true);
    }
    buildProfileUI();
    renderStats();
    wireHome();
    wireLobby();
    wireGame();
    wireReview();
    wireResults();

    // estatísticas no rodapé
    if (State.meta.stats) {
      $('#server-stats').textContent =
        `${State.meta.stats.rooms} salas · ${State.meta.stats.players} jogadores online`;
    }
  }

  // =========================================================
  // HOME / PERFIL
  // =========================================================
  function buildProfileUI() {
    const p = State.profile;
    if (!p.avatar) p.avatar = State.meta.avatars[0];
    if (!p.color) p.color = State.meta.colors[5] || State.meta.colors[0];
    $('#nickname').value = p.nickname || '';

    const ag = $('#avatar-grid');
    ag.innerHTML = '';
    State.meta.avatars.forEach((a) => {
      const el = document.createElement('div');
      el.className = 'avatar-opt' + (a === p.avatar ? ' selected' : '');
      el.textContent = a;
      el.onclick = () => {
        p.avatar = a;
        $$('.avatar-opt').forEach((x) => x.classList.remove('selected'));
        el.classList.add('selected');
        Profile.save(p);
      };
      ag.appendChild(el);
    });

    const cg = $('#color-grid');
    cg.innerHTML = '';
    State.meta.colors.forEach((c) => {
      const el = document.createElement('div');
      el.className = 'color-opt' + (c === p.color ? ' selected' : '');
      el.style.background = c;
      el.onclick = () => {
        p.color = c;
        $$('.color-opt').forEach((x) => x.classList.remove('selected'));
        el.classList.add('selected');
        Profile.save(p);
      };
      cg.appendChild(el);
    });

    $('#nickname').addEventListener('input', (e) => {
      p.nickname = e.target.value;
      Profile.save(p);
    });
  }

  function renderStats() {
    const s = Profile.loadStats();
    $('#stat-games').textContent = s.gamesPlayed;
    $('#stat-wins').textContent = s.wins;
    $('#stat-points').textContent = s.totalPoints;
    $('#stat-best').textContent = s.bestRoundScore;
  }

  function currentProfile() {
    const p = State.profile;
    return {
      nickname: (p.nickname || '').trim() || 'Jogador',
      avatar: p.avatar,
      color: p.color,
    };
  }

  function wireHome() {
    $('#btn-create').onclick = () => {
      socket.emit('room:create', currentProfile(), (res) => {
        if (!res?.ok) return toast(res?.error || 'Erro ao criar sala.', true);
        State.you = res.you;
        applyRoomState(res.state);
        showScreen('screen-lobby');
        toast('Sala criada! Compartilhe o código.');
      });
    };

    $('#btn-join').onclick = doJoin;
    $('#join-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') doJoin(); });
    $('#join-code').addEventListener('input', (e) => {
      e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    });

    // auto-join via ?sala=CODE
    const params = new URLSearchParams(location.search);
    const pre = params.get('sala') || params.get('room');
    if (pre) $('#join-code').value = pre.toUpperCase();
  }

  function doJoin() {
    const code = $('#join-code').value.trim().toUpperCase();
    if (code.length < 4) return toast('Digite o código da sala.', true);
    socket.emit('room:join', { code, profile: currentProfile() }, (res) => {
      if (!res?.ok) return toast(res?.error || 'Erro ao entrar.', true);
      State.you = res.you;
      applyRoomState(res.state);
      showScreen('screen-lobby');
    });
  }

  // =========================================================
  // ESTADO DA SALA
  // =========================================================
  function applyRoomState(state) {
    if (!state) return;
    State.room = state;
    setHostMode(state.hostId === State.you);
    State.categories = state.config.categories;

    $('#room-code').textContent = state.code;
    renderLobbyPlayers(state);
    renderConfig(state);

    // sincroniza inputs de config (apenas se host e estiver no lobby)
    if (State.isHost && state.state === 'lobby') {
      const r = $('#cfg-rounds'), t = $('#cfg-time');
      if (document.activeElement !== r) r.value = state.config.roundCount;
      if (document.activeElement !== t) t.value = state.config.roundTimeSec;
    }
  }

  function renderLobbyPlayers(state) {
    $('#player-count').textContent = state.players.length;
    const list = $('#lobby-players');
    list.innerHTML = '';
    state.players.forEach((p) => {
      const row = document.createElement('div');
      row.className = 'player-row' + (p.connected ? '' : ' disconnected');
      row.style.borderLeftColor = p.color;
      row.innerHTML = `
        <div class="player-avatar" style="box-shadow:0 0 0 2px ${esc(p.color)}">${esc(p.avatar)}</div>
        <span class="player-name ${p.id === State.you ? 'you' : ''}">${esc(p.nickname)}</span>
        ${p.isHost ? '<span class="badge-host">HOST</span>' : ''}
      `;
      list.appendChild(row);
    });
  }

  // =========================================================
  // CONFIGURAÇÃO (LOBBY)
  // =========================================================
  function renderConfig(state) {
    const cfg = state.config;
    $('#cat-count').textContent = `(${cfg.categories.length})`;

    // chips de categorias atuais
    const chips = $('#category-chips');
    chips.innerHTML = '';
    cfg.categories.forEach((cat, i) => {
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.innerHTML = `${esc(cat)}` +
        (State.isHost ? ` <span class="chip-x" data-i="${i}">✕</span>` : '');
      chips.appendChild(chip);
    });
    if (State.isHost) {
      chips.querySelectorAll('.chip-x').forEach((x) => {
        x.onclick = () => removeCategory(Number(x.dataset.i));
      });
    }

    // sugestões
    const sug = $('#suggested-chips');
    sug.innerHTML = '';
    State.meta.suggestedCategories.forEach((cat) => {
      const added = cfg.categories.some((c) => c.toLowerCase() === cat.toLowerCase());
      const chip = document.createElement('span');
      chip.className = 'chip' + (added ? ' added' : '');
      chip.textContent = '+ ' + cat;
      chip.onclick = () => { if (!added) addCategory(cat); };
      sug.appendChild(chip);
    });

    // readonly para não-host
    const ro = $('#config-readonly');
    ro.innerHTML = `
      <div class="ro-line"><span>Rodadas</span><strong>${cfg.roundCount}</strong></div>
      <div class="ro-line"><span>Tempo por rodada</span><strong>${cfg.roundTimeSec}s</strong></div>
      <div class="ro-line"><span>Letras difíceis</span><strong>${cfg.letterPool.includes('K') ? 'sim' : 'não'}</strong></div>
    `;

    $('#cfg-hardletters').checked = cfg.letterPool.includes('K');
  }

  function pushConfig(partial) {
    socket.emit('room:config', partial, (res) => {
      if (!res?.ok && res?.error) toast(res.error, true);
    });
  }

  function addCategory(cat) {
    const cats = [...State.room.config.categories, cat];
    pushConfig({ categories: cats });
  }
  function removeCategory(i) {
    const cats = State.room.config.categories.filter((_, idx) => idx !== i);
    if (cats.length < (State.meta.limits.MIN_CATEGORIES || 2))
      return toast('Mínimo de 2 categorias.', true);
    pushConfig({ categories: cats });
  }

  function wireLobby() {
    $('#btn-copy').onclick = () => {
      navigator.clipboard?.writeText(State.room.code).then(
        () => toast('Código copiado!'),
        () => toast(State.room.code)
      );
    };
    $('#btn-share').onclick = () => {
      const url = `${location.origin}/?sala=${State.room.code}`;
      if (navigator.share) {
        navigator.share({ title: 'Adedonha Online', text: 'Bora jogar Adedonha!', url });
      } else {
        navigator.clipboard?.writeText(url).then(() => toast('Link copiado!'));
      }
    };
    $('#btn-leave-lobby').onclick = leaveRoom;

    $('#btn-add-cat').onclick = () => {
      const v = $('#new-category').value.trim();
      if (v) { addCategory(v); $('#new-category').value = ''; }
    };
    $('#new-category').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') $('#btn-add-cat').click();
    });

    $('#cfg-rounds').addEventListener('change', (e) =>
      pushConfig({ roundCount: Number(e.target.value) }));
    $('#cfg-time').addEventListener('change', (e) =>
      pushConfig({ roundTimeSec: Number(e.target.value) }));
    $('#cfg-hardletters').addEventListener('change', (e) => {
      const base = 'ABCDEFGHIJLMNOPQRSTUV'.split('');
      const full = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
      pushConfig({ letterPool: e.target.checked ? full : base });
    });

    $('#btn-start').onclick = () => {
      socket.emit('game:start', (res) => {
        if (!res?.ok) toast(res?.error || 'Não foi possível iniciar.', true);
      });
    };

    // chat (lobby)
    wireChatInput('#chat-input', '#btn-chat-send');
  }

  function leaveRoom() {
    socket.emit('room:leave');
    State.room = null;
    State.you = null;
    stopTimer();
    showScreen('screen-home');
    renderStats();
  }

  // =========================================================
  // CHAT
  // =========================================================
  function wireChatInput(inputSel, btnSel) {
    const input = $(inputSel);
    const send = () => {
      const txt = input.value.trim();
      if (!txt) return;
      socket.emit('chat:send', txt);
      input.value = '';
    };
    $(btnSel).onclick = send;
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
  }

  function renderChat() {
    const html = State.chat.map((m) => {
      if (m.system) {
        return `<div class="chat-msg system">${esc(m.text)}</div>`;
      }
      const mine = m.playerId === State.you;
      return `<div class="chat-msg ${mine ? 'mine' : ''}">
        <span class="cm-avatar">${esc(m.avatar)}</span><span class="cm-author" style="color:${esc(m.color)}">${esc(m.nickname)}:</span>
        ${esc(m.text)}
      </div>`;
    }).join('');
    ['#chat-messages', '#chat-messages-game'].forEach((sel) => {
      const box = $(sel);
      if (box) { box.innerHTML = html; box.scrollTop = box.scrollHeight; }
    });
  }

  // =========================================================
  // JOGO (RODADA)
  // =========================================================
  function wireGame() {
    $('#btn-stop').onclick = () => {
      collectAnswers();
      socket.emit('round:stop', State.answers, (res) => {
        if (!res?.ok) return;
        State.stopped = true;
        $('#btn-stop').disabled = true;
      });
    };
    wireChatInput('#chat-input-game', '#btn-chat-send-game');
  }

  function startRound(info) {
    State.categories = info.categories;
    State.letter = info.letter;
    State.answers = {};
    State.stopped = false;
    State.roundEnded = false;

    $('#game-round').textContent = `Rodada ${info.round}/${info.totalRounds}`;
    $('#game-letter').textContent = info.letter;
    $('#btn-stop').disabled = false;
    $('#stop-alert').hidden = true;

    renderAnswerInputs();
    showScreen('screen-game');
    startTimer(info.timeSec, 'round');
    setTimeout(() => $('.answer-item .input')?.focus(), 100);
  }

  function renderAnswerInputs() {
    const grid = $('#answers-grid');
    grid.innerHTML = '';
    State.categories.forEach((cat, i) => {
      const item = document.createElement('div');
      item.className = 'answer-item';
      item.innerHTML = `
        <label>${esc(cat)}</label>
        <input class="input" type="text" maxlength="40" data-i="${i}"
               placeholder="com ${esc(State.letter)}…" autocomplete="off" autocorrect="off" />
      `;
      grid.appendChild(item);
    });
    grid.querySelectorAll('input').forEach((inp) => {
      inp.addEventListener('input', () => {
        const i = Number(inp.dataset.i);
        State.answers[i] = inp.value;
        inp.parentElement.classList.toggle('filled', inp.value.trim().length > 0);
        debouncedSync();
      });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          const inputs = [...grid.querySelectorAll('input')];
          const idx = inputs.indexOf(inp);
          if (idx < inputs.length - 1) inputs[idx + 1].focus();
        }
      });
    });
  }

  function collectAnswers() {
    $$('#answers-grid input').forEach((inp) => {
      State.answers[Number(inp.dataset.i)] = inp.value;
    });
  }

  let syncTimer;
  function debouncedSync() {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      collectAnswers();
      socket.emit('round:answers', State.answers);
    }, 400);
  }

  function renderGamePlayers(state) {
    const box = $('#game-players');
    if (!box) return;
    box.innerHTML = '';
    state.players.forEach((p) => {
      const el = document.createElement('div');
      el.className = 'mini-player' + (p.submitted ? ' done' : '');
      el.innerHTML = `
        <span>${esc(p.avatar)}</span>
        <span>${esc(p.nickname)}</span>
        <span class="mp-status">${p.submitted
          ? '<span class="mp-check">✓ pronto</span>'
          : '<span class="mp-typing">escrevendo…</span>'}</span>
      `;
      box.appendChild(el);
    });
  }

  // ---------- Timer ----------
  function startTimer(seconds, mode) {
    stopTimer();
    State.timer = { remaining: seconds, total: seconds, mode, id: null };
    updateTimerUI();
    State.timer.id = setInterval(() => {
      State.timer.remaining -= 1;
      updateTimerUI();
      if (State.timer.remaining <= 0) {
        stopTimer();
        if (!State.roundEnded && !State.stopped) {
          // tempo esgotou: submete automaticamente
          collectAnswers();
          socket.emit('round:submit', State.answers);
          $('#btn-stop').disabled = true;
        }
      }
    }, 1000);
  }

  function updateTimerUI() {
    const { remaining, total } = State.timer;
    $('#timer-text').textContent = Math.max(0, remaining);
    const frac = total > 0 ? Math.max(0, remaining) / total : 0;
    const offset = CIRC * (1 - frac);
    $('#timer-fg').style.strokeDashoffset = offset;
    $('.timer-wrap').classList.toggle('danger', remaining <= 10);
  }

  function stopTimer() {
    if (State.timer.id) clearInterval(State.timer.id);
    State.timer.id = null;
  }

  // =========================================================
  // REVIEW (CONFERÊNCIA)
  // =========================================================
  function wireReview() {
    $('#btn-confirm-scores').onclick = () => {
      socket.emit('review:confirm', (res) => {
        if (!res?.ok) toast(res?.error || 'Erro ao confirmar.', true);
      });
    };
  }

  function showReview(data) {
    stopTimer();
    State.roundEnded = true;
    State.review = data;
    $('#review-letter').textContent = data.letter;
    renderReview(data);
    showScreen('screen-review');
  }

  function renderReview(data) {
    const playersById = {};
    data.players.forEach((p) => { playersById[p.id] = p; });

    const container = $('#review-categories');
    container.innerHTML = '';
    data.breakdown.forEach((row) => {
      const cat = document.createElement('div');
      cat.className = 'review-cat';
      let answersHtml = '';
      data.players.forEach((pl) => {
        const cell = row.cells[pl.id];
        if (!cell) return;
        const pts = cell.points;
        const ptsClass = pts === 100 ? 'p100' : pts === 50 ? 'p50' : 'p0';
        const empty = !cell.answer.trim();
        const isMine = pl.id === State.you;
        const canChallenge = !isMine && !empty;
        answersHtml += `
          <div class="review-answer">
            <span class="ra-avatar">${esc(pl.avatar)}</span>
            <span class="ra-name">${esc(pl.nickname)}</span>
            <span class="ra-text ${empty ? 'empty' : ''}">${empty ? '(vazio)' : esc(cell.answer)}</span>
            <span class="ra-reason ${cell.points === 0 && !empty ? 'invalid' : ''}">${esc(cell.reason)}</span>
            ${canChallenge ? `<button class="btn-challenge" data-target="${esc(pl.id)}" data-cat="${row.index}">
              ⚑ ${cell.challengeVotes > 0 ? cell.challengeVotes : 'contestar'}
            </button>` : ''}
            <span class="ra-points ${ptsClass}">${pts}</span>
          </div>`;
      });
      cat.innerHTML = `<div class="review-cat-title">${esc(row.category)}</div>
        <div class="review-answers">${answersHtml}</div>`;
      container.appendChild(cat);
    });

    container.querySelectorAll('.btn-challenge').forEach((btn) => {
      btn.onclick = () => {
        socket.emit('review:challenge', {
          targetId: btn.dataset.target,
          categoryIndex: Number(btn.dataset.cat),
        });
      };
    });
  }

  function updateReviewLive(data) {
    // recalcula pontos/votos sem recriar tudo do zero
    if (!State.review) return;
    State.review.breakdown = data.breakdown;
    State.review.roundScores = data.roundScores;
    renderReview(State.review);
  }

  // =========================================================
  // RESULTADOS
  // =========================================================
  function wireResults() {
    $('#btn-next-round').onclick = () => {
      socket.emit('game:next', (res) => {
        if (!res?.ok) toast(res?.error || 'Erro.', true);
      });
    };
    $('#btn-play-again').onclick = () => {
      socket.emit('game:again', (res) => {
        if (!res?.ok) toast(res?.error || 'Erro.', true);
      });
    };
    $('#btn-back-home').onclick = leaveRoom;
  }

  function showRoundResults(data) {
    State.roundEnded = true;
    // registra recorde pessoal de rodada
    const myRound = data.roundScores[State.you] || 0;
    Profile.recordRoundScore(myRound);

    $('#results-title').textContent =
      `Placar — Rodada ${data.round}/${data.totalRounds}`;
    $('#btn-next-round').textContent = data.isLastRound
      ? 'Ver resultado final 🏆' : 'Próxima rodada ▶️';

    renderRanking('#round-ranking', data.ranking, data.roundScores, true);
    showScreen('screen-results');
  }

  function renderRanking(sel, ranking, deltas, showDelta) {
    const max = Math.max(...ranking.map((r) => r.score), 1);
    const box = $(sel);
    box.innerHTML = '';
    ranking.forEach((r, i) => {
      const row = document.createElement('div');
      row.className = 'rank-row' + (i === 0 ? ' first' : '');
      const delta = deltas?.[r.id] || 0;
      row.innerHTML = `
        <div class="rank-bar" style="width:${(r.score / max) * 100}%"></div>
        <span class="rank-pos">${i + 1}º</span>
        <span class="rank-avatar">${esc(r.avatar)}</span>
        <span class="rank-name" style="color:${esc(r.color)}">${esc(r.nickname)}${r.id === State.you ? ' (você)' : ''}</span>
        ${showDelta && delta ? `<span class="rank-delta">+${delta}</span>` : ''}
        <span class="rank-total">${r.score}</span>
      `;
      box.appendChild(row);
    });
  }

  function showFinal(data) {
    stopTimer();
    const ranking = data.ranking;
    // salva estatísticas da partida
    const me = ranking.find((r) => r.id === State.you);
    const topScore = ranking[0]?.score || 0;
    const won = me && me.score === topScore && topScore > 0;
    Profile.recordGame({
      won,
      myTotalPoints: me?.score || 0,
      rounds: State.room?.totalRounds || 0,
    });

    renderPodium(ranking);
    renderRanking('#final-ranking', ranking, null, false);
    showScreen('screen-final');
    launchConfetti();
  }

  function renderPodium(ranking) {
    const podium = $('#podium');
    const order = [1, 0, 2]; // 2º, 1º, 3º (visual)
    podium.innerHTML = '';
    order.forEach((idx) => {
      const r = ranking[idx];
      if (!r) return;
      const place = idx + 1;
      const spot = document.createElement('div');
      spot.className = `podium-spot podium-${place}`;
      spot.innerHTML = `
        <div class="podium-avatar">${esc(r.avatar)}</div>
        <div class="podium-name" style="color:${esc(r.color)}">${esc(r.nickname)}</div>
        <div class="podium-score">${r.score} pts</div>
        <div class="podium-bar">${place === 1 ? '👑' : place + 'º'}</div>
      `;
      podium.appendChild(spot);
    });
  }

  function launchConfetti() {
    const box = $('#confetti');
    box.innerHTML = '';
    const colors = State.meta.colors.length ? State.meta.colors : ['#7c5cff', '#ff4d8d', '#2dd4a7', '#ffc857'];
    for (let i = 0; i < 80; i++) {
      const c = document.createElement('i');
      c.style.left = Math.random() * 100 + '%';
      c.style.background = colors[Math.floor(Math.random() * colors.length)];
      c.style.animationDuration = (2 + Math.random() * 2) + 's';
      c.style.animationDelay = Math.random() * 0.8 + 's';
      box.appendChild(c);
    }
    setTimeout(() => { box.innerHTML = ''; }, 5000);
  }

  // =========================================================
  // SOCKET EVENTS
  // =========================================================
  socket.on('room:state', (state) => {
    applyRoomState(state);
    if (state.state === 'playing') renderGamePlayers(state);
  });

  socket.on('chat:history', (history) => {
    State.chat = history.map((m) => ({ ...m }));
    renderChat();
  });
  socket.on('chat:message', (msg) => {
    State.chat.push(msg);
    if (State.chat.length > 100) State.chat.shift();
    renderChat();
  });
  socket.on('system:message', (text) => {
    State.chat.push({ system: true, text });
    renderChat();
  });

  socket.on('round:start', (info) => startRound(info));

  socket.on('round:stopped', (data) => {
    if (data.byId !== State.you) {
      const alert = $('#stop-alert');
      alert.hidden = false;
      let c = data.countdown;
      alert.textContent = `🛑 ${data.by} deu STOP! Você tem ${c}s para terminar…`;
      // reinicia timer para o countdown do stop
      startTimer(data.countdown, 'stop');
      const cd = setInterval(() => {
        c -= 1;
        if (c <= 0 || State.roundEnded) { clearInterval(cd); return; }
        alert.textContent = `🛑 ${data.by} deu STOP! Você tem ${c}s para terminar…`;
      }, 1000);
    }
  });

  socket.on('round:review', (data) => showReview(data));
  socket.on('review:update', (data) => updateReviewLive(data));
  socket.on('round:results', (data) => showRoundResults(data));
  socket.on('game:over', (data) => showFinal(data));
  socket.on('game:lobby', (state) => {
    State.you = State.you; // mantém
    applyRoomState(state);
    showScreen('screen-lobby');
    toast('Nova partida! Configurem e iniciem.');
  });

  socket.on('connect', () => { /* conectado */ });
  socket.on('disconnect', () => toast('Conexão perdida. Reconectando…', true));
  socket.on('connect_error', () => toast('Falha de conexão.', true));

  // =========================================================
  let _initDone = false;
  function boot() { if (_initDone) return; _initDone = true; init(); }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
