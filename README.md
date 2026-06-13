# 🎯 Adedonha Online

Adedonha (Stop / Adedanha) **multiplayer em tempo real**: crie uma sala, compartilhe o código com os amigos, escolham as categorias e joguem com chat, contestação de respostas, ranking e pódio.

Feito com **Node.js + Express + Socket.IO** no backend e **JavaScript puro** no frontend (sem framework, sem build).

---

## ✨ Funcionalidades

- **Salas online** com código de 5 caracteres para entrar (`?sala=XXXXX` também funciona por link).
- **Perfil do jogador** (apelido, avatar e cor) com **estatísticas persistentes** no navegador: partidas, vitórias, pontos totais e recorde por rodada.
- **Chat em tempo real** no lobby e durante a partida.
- **Configuração pelo host**: categorias (com sugestões prontas + customizadas), número de rodadas, tempo por rodada e opção de incluir letras difíceis (K, W, Y).
- **Sorteio de letra** sem repetir entre as rodadas.
- **Botão STOP**: quem termina primeiro encerra a rodada; os outros têm 10s para finalizar.
- **Conferência com contestação**: cada jogador pode contestar respostas dos outros. Maioria invalida.
- **Pontuação clássica**: resposta única válida = **100**, repetida = **50**, inválida/vazia = **0**.
- **Ranking ao vivo** e **pódio final** com confete.
- **Responsivo**: funciona no celular e no desktop.

---

## 🚀 Como rodar localmente

Pré-requisito: **Node.js 18+**.

```bash
npm install     # instala dependências
npm start       # inicia o servidor
```

Abra **http://localhost:3000** no navegador. Para testar sozinho, abra em várias abas/janelas.

Modo desenvolvimento (reinicia ao salvar):

```bash
npm run dev
```

---

## 👥 Como jogar com os amigos (online de verdade)

O servidor precisa estar acessível pela internet. Duas opções fáceis:

**1. Túnel rápido (partida casual):**
```bash
npm start
# em outro terminal:
npx localtunnel --port 3000      # ou: ngrok http 3000
```
Compartilhe a URL gerada.

**2. Deploy (recomendado):** suba em [Railway](https://railway.app), [Render](https://render.com) ou similar. O servidor já respeita a variável `PORT`, então funciona sem config extra. Comando de start: `npm start`.

---

## 🎮 Fluxo de uma partida

1. Defina seu **perfil** (apelido, avatar, cor).
2. **Crie uma sala** ou **entre com o código**.
3. No lobby, o **host** ajusta categorias, rodadas e tempo.
4. O host **inicia**. A cada rodada sorteia-se uma **letra**.
5. Preencha as categorias com palavras começando pela letra. Quem terminar aperta **STOP!**.
6. Na **conferência**, confiram as respostas e **contestem** o que estiver errado.
7. O host **confirma a pontuação** e o ranking é atualizado.
8. Ao fim das rodadas, sai o **pódio**. O host pode **jogar de novo**.

---

## 🏗️ Estrutura do projeto

```
adedonha/
├── server.js              # Express + Socket.IO (eventos do jogo)
├── src/
│   ├── constants.js       # categorias, letras, pontuação, limites
│   ├── Room.js            # estado e regras da sala/jogo
│   └── GameManager.js     # gerência de salas e códigos
├── public/
│   ├── index.html         # telas (home, lobby, jogo, review, resultados)
│   ├── css/style.css      # estilos
│   └── js/
│       ├── profile.js     # perfil + estatísticas (localStorage)
│       └── app.js         # cliente: socket, telas, render
├── test_room.mjs          # testes unitários (lógica de jogo)
└── test_integration.mjs   # testes end-to-end (2 clientes reais)
```

---

## 🧪 Testes

```bash
npm test
```

Roda os testes unitários (pontuação, contestação, ranking, chat) e os de integração (criação de sala, entrada, STOP, conferência e ranking final com clientes Socket.IO reais).

---

## 📡 Eventos Socket.IO (resumo)

**Cliente → Servidor:** `room:create`, `room:join`, `room:config`, `player:update`, `game:start`, `round:answers`, `round:stop`, `round:submit`, `review:challenge`, `review:confirm`, `game:next`, `game:again`, `chat:send`, `room:leave`.

**Servidor → Cliente:** `room:state`, `chat:history`, `chat:message`, `system:message`, `round:start`, `round:stopped`, `round:review`, `review:update`, `round:results`, `game:over`, `game:lobby`.

---

## 📝 Licença

MIT
