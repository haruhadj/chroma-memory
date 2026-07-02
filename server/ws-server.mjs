import http from 'http';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import { calculateScore, getRandomHSB } from './color-utils.mjs';

const PORT = Number(process.env.CHROMA_MEMORY_PORT) || 3002;
const MEMORIZE_MS = 5000;
const GUESS_MS = 30000;
const ROUND_RESULT_MS = 3500;
const MAX_PLAYERS = 5;
const TOTAL_ROUNDS = 5;

const app = express();
app.use(cors());

const server = http.createServer(app);
const io = new Server(server, {
  path: '/chroma-memory-ws/',
  cors: {
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }

      const allowed = [
        /^https?:\/\/localhost:\d+$/,
        /^https?:\/\/127\.0\.0\.1:\d+$/,
        /^https?:\/\/192\.168\.\d{1,3}\.\d{1,3}:\d+$/,
        /^https?:\/\/10\.\d{1,3}\.\d{1,3}\.\d{1,3}:\d+$/,
        /^https?:\/\/172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}:\d+$/,
        /^https?:\/\/skillforge\.haruhadj\.duckdns\.org$/,
      ];
      callback(allowed.some((re) => re.test(origin)) ? null : new Error('Not allowed by CORS'), true);
    },
    methods: ['GET', 'POST'],
  },
});

const rooms = new Map();

function sanitizeName(input) {
  const clean = typeof input === 'string' ? input.trim() : '';
  if (!clean) {
    return 'Player';
  }
  return clean.slice(0, 32);
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    code = '';
    for (let i = 0; i < 6; i += 1) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
  } while (rooms.has(code));
  return code;
}

function clearRoomTimers(room) {
  if (room.memorizeTimer) clearTimeout(room.memorizeTimer);
  if (room.guessTimer) clearTimeout(room.guessTimer);
  if (room.resultTimer) clearTimeout(room.resultTimer);
  room.memorizeTimer = null;
  room.guessTimer = null;
  room.resultTimer = null;
}

function createRoomSnapshot(room) {
  return {
    code: room.code,
    status: room.status,
    phase: room.phase,
    round: room.round,
    totalRounds: TOTAL_ROUNDS,
    hostId: room.hostId,
    players: room.players.map((player) => ({
      id: player.id,
      name: player.name,
      totalScore: Number(player.totalScore.toFixed(2)),
      roundScores: player.roundScores,
      isHost: player.id === room.hostId,
    })),
    memorizeEndsAt: room.memorizeEndsAt,
    guessEndsAt: room.guessEndsAt,
    submissionsCount: room.submissions.size,
    submittedPlayerIds: Array.from(room.submissions.keys()),
    targetColor: room.phase === 'MEMORIZE' || room.phase === 'RESULT' ? room.currentTarget : null,
    lastRoundResult: room.lastRoundResult,
    summary: room.phase === 'SUMMARY' ? room.summary : null,
  };
}

function emitSnapshot(room) {
  io.to(room.code).emit('room_snapshot', createRoomSnapshot(room));
}

function toSummary(room) {
  const ranking = [...room.players]
    .sort((a, b) => b.totalScore - a.totalScore)
    .map((player) => ({
      playerId: player.id,
      name: player.name,
      totalScore: Number(player.totalScore.toFixed(2)),
      averageScore: Number((player.totalScore / TOTAL_ROUNDS).toFixed(2)),
    }));

  room.summary = {
    ranking,
    rounds: room.roundHistory,
  };
  room.phase = 'SUMMARY';
  room.status = 'FINISHED';
  room.memorizeEndsAt = null;
  room.guessEndsAt = null;
  room.submissions.clear();
  room.currentTarget = null;
  emitSnapshot(room);
}

function startRound(room) {
  clearRoomTimers(room);
  room.phase = 'MEMORIZE';
  room.currentTarget = getRandomHSB();
  room.lastRoundResult = null;
  room.submissions.clear();
  room.memorizeEndsAt = Date.now() + MEMORIZE_MS;
  room.guessEndsAt = null;
  emitSnapshot(room);

  room.memorizeTimer = setTimeout(() => {
    room.phase = 'GUESS';
    room.memorizeEndsAt = null;
    room.guessEndsAt = Date.now() + GUESS_MS;
    emitSnapshot(room);

    room.guessTimer = setTimeout(() => {
      finalizeRound(room);
    }, GUESS_MS);
  }, MEMORIZE_MS);
}

function finalizeRound(room) {
  if (room.phase !== 'GUESS') {
    return;
  }

  clearRoomTimers(room);
  room.phase = 'RESULT';
  room.guessEndsAt = null;

  const results = room.players.map((player) => {
    const guess = room.submissions.get(player.id) || null;
    if (!guess) {
      player.roundScores.push(0);
      return {
        playerId: player.id,
        name: player.name,
        guess: null,
        score: 0,
        deltaE: null,
        noSubmission: true,
      };
    }

    const score = calculateScore(room.currentTarget, guess);
    player.totalScore += score.finalScore;
    player.roundScores.push(score.finalScore);

    return {
      playerId: player.id,
      name: player.name,
      guess,
      score: score.finalScore,
      deltaE: score.deltaE,
      noSubmission: false,
    };
  });

  room.lastRoundResult = {
    round: room.round,
    target: room.currentTarget,
    results,
  };
  room.roundHistory.push(room.lastRoundResult);
  emitSnapshot(room);

  room.resultTimer = setTimeout(() => {
    if (room.round >= TOTAL_ROUNDS) {
      toSummary(room);
      return;
    }

    room.round += 1;
    startRound(room);
  }, ROUND_RESULT_MS);
}

function leaveRoom(socket, roomCode) {
  if (!roomCode) {
    return;
  }

  const room = rooms.get(roomCode);
  if (!room) {
    return;
  }

  clearRoomTimers(room);
  room.players = room.players.filter((player) => player.id !== socket.id);
  room.submissions.delete(socket.id);
  socket.leave(roomCode);

  if (room.players.length === 0) {
    rooms.delete(roomCode);
    return;
  }

  if (room.hostId === socket.id) {
    room.hostId = room.players[0].id;
  }

  if (room.status === 'PLAYING' && room.phase === 'GUESS') {
    const allSubmitted = room.players.every((player) => room.submissions.has(player.id));
    if (allSubmitted) {
      finalizeRound(room);
      return;
    }
  }

  if (room.status === 'PLAYING' && room.players.length < 2) {
    toSummary(room);
    return;
  }

  emitSnapshot(room);
}

io.on('connection', (socket) => {
  socket.on('create_room', ({ playerName } = {}) => {
    const code = generateRoomCode();
    const room = {
      code,
      status: 'LOBBY',
      phase: 'LOBBY',
      round: 1,
      hostId: socket.id,
      players: [{ id: socket.id, name: sanitizeName(playerName), totalScore: 0, roundScores: [] }],
      currentTarget: null,
      submissions: new Map(),
      memorizeEndsAt: null,
      guessEndsAt: null,
      lastRoundResult: null,
      roundHistory: [],
      summary: null,
      memorizeTimer: null,
      guessTimer: null,
      resultTimer: null,
    };

    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;
    emitSnapshot(room);
  });

  socket.on('join_room', ({ roomCode, playerName } = {}) => {
    const code = String(roomCode || '').toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      socket.emit('room_error', { message: 'Room not found.' });
      return;
    }

    if (room.status !== 'LOBBY') {
      socket.emit('room_error', { message: 'Game already started. Wait for lobby.' });
      return;
    }

    if (room.players.length >= MAX_PLAYERS) {
      socket.emit('room_error', { message: 'Room is full.' });
      return;
    }

    room.players.push({
      id: socket.id,
      name: sanitizeName(playerName),
      totalScore: 0,
      roundScores: [],
    });
    socket.join(code);
    socket.data.roomCode = code;
    emitSnapshot(room);
  });

  socket.on('start_game', () => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);
    if (!room) return;

    if (socket.id !== room.hostId) {
      socket.emit('room_error', { message: 'Only the host can start the game.' });
      return;
    }

    if (room.players.length < 2) {
      socket.emit('room_error', { message: 'Need at least 2 players.' });
      return;
    }

    room.status = 'PLAYING';
    room.phase = 'MEMORIZE';
    room.round = 1;
    room.roundHistory = [];
    room.summary = null;
    room.players = room.players.map((player) => ({
      ...player,
      totalScore: 0,
      roundScores: [],
    }));
    startRound(room);
  });

  socket.on('submit_guess', (guess) => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);
    if (!room || room.phase !== 'GUESS') return;

    if (room.submissions.has(socket.id)) return;

    const safeGuess = {
      h: Math.max(0, Math.min(360, Number(guess?.h ?? 0))),
      s: Math.max(0, Math.min(100, Number(guess?.s ?? 0))),
      b: Math.max(0, Math.min(100, Number(guess?.b ?? 0))),
    };

    room.submissions.set(socket.id, safeGuess);
    emitSnapshot(room);

    const allSubmitted = room.players.every((player) => room.submissions.has(player.id));
    if (allSubmitted) {
      finalizeRound(room);
    }
  });

  socket.on('rematch_to_lobby', () => {
    const roomCode = socket.data.roomCode;
    const room = rooms.get(roomCode);
    if (!room) return;

    if (socket.id !== room.hostId) {
      socket.emit('room_error', { message: 'Only the host can reset to lobby.' });
      return;
    }

    clearRoomTimers(room);
    room.status = 'LOBBY';
    room.phase = 'LOBBY';
    room.round = 1;
    room.currentTarget = null;
    room.submissions.clear();
    room.memorizeEndsAt = null;
    room.guessEndsAt = null;
    room.lastRoundResult = null;
    room.roundHistory = [];
    room.summary = null;
    room.players = room.players.map((player) => ({
      ...player,
      totalScore: 0,
      roundScores: [],
    }));

    emitSnapshot(room);
  });

  socket.on('leave_room', () => {
    leaveRoom(socket, socket.data.roomCode);
    socket.data.roomCode = null;
  });

  socket.on('disconnect', () => {
    leaveRoom(socket, socket.data.roomCode);
  });
});

server.listen(PORT, () => {
  console.log(`[ChromaMemory] WebSocket server listening on http://localhost:${PORT}`);
});
