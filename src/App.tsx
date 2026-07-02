import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { io, Socket } from 'socket.io-client';
import { ArrowRight, Check, Eye, EyeOff, RotateCcw, Trophy, Users } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import ColorSlider from './components/ColorSlider';
import { HSB, calculateScore, getRandomHSB, hsbToCss } from './utils/colorUtils';
import { playButtonClick, playPhaseTransition, playScoreReveal, playPerfectScore, playSliderChange, playConnectionSound } from './utils/soundUtils';
import { getColorPattern, getColorDescription } from './utils/colorBlindUtils';

type SinglePhase = 'START' | 'MEMORIZE' | 'GUESS' | 'RESULT' | 'SUMMARY';
type AppMode = 'MENU' | 'SINGLEPLAYER' | 'MULTIPLAYER';
type MultiPhase = 'LOBBY' | 'MEMORIZE' | 'GUESS' | 'RESULT' | 'SUMMARY';

type RoundEntry = {
  target: HSB;
  guess: HSB;
  result: ReturnType<typeof calculateScore>;
};

type MultiRoundResult = {
  round: number;
  target: HSB;
  results: Array<{
    playerId: string;
    name: string;
    guess: HSB | null;
    score: number;
    deltaE: number | null;
    noSubmission: boolean;
  }>;
};

type MultiSnapshot = {
  code: string;
  status: 'LOBBY' | 'PLAYING' | 'FINISHED';
  phase: MultiPhase;
  round: number;
  totalRounds: number;
  hostId: string;
  players: Array<{
    id: string;
    name: string;
    totalScore: number;
    roundScores: number[];
    isHost: boolean;
  }>;
  memorizeEndsAt: number | null;
  guessEndsAt: number | null;
  submissionsCount: number;
  submittedPlayerIds: string[];
  targetColor: HSB | null;
  lastRoundResult: MultiRoundResult | null;
  summary: {
    ranking: Array<{
      playerId: string;
      name: string;
      totalScore: number;
      averageScore: number;
    }>;
    rounds: MultiRoundResult[];
  } | null;
};

const TOTAL_ROUNDS = 5;
const MEMORIZE_TIME = 5000;
const MULTI_GUESS_TIME = 30000;

function msLeft(deadline: number | null, now: number) {
  if (!deadline) return 0;
  return Math.max(0, deadline - now);
}

function readPlayerName(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const data = payload as { type?: string; data?: { name?: string } };
  if (data.type !== 'PLAYER_INFO') return null;
  const name = data.data?.name;
  if (!name || typeof name !== 'string') return null;
  const cleaned = name.trim();
  return cleaned ? cleaned.slice(0, 32) : null;
}

function readPlayerNameFromUrl(): string | null {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('name') || params.get('playerName') || params.get('username');
  if (!raw) return null;
  const cleaned = raw.trim();
  return cleaned ? cleaned.slice(0, 32) : null;
}

export default function App() {
  const [mode, setMode] = useState<AppMode>('MENU');

  const [singlePhase, setSinglePhase] = useState<SinglePhase>('START');
  const [singleRound, setSingleRound] = useState(1);
  const [targetColor, setTargetColor] = useState<HSB>({ h: 0, s: 0, b: 0 });
  const [guessColor, setGuessColor] = useState<HSB>({ h: 180, s: 50, b: 50 });
  const [singleTimeLeft, setSingleTimeLeft] = useState(MEMORIZE_TIME);
  const [scores, setScores] = useState<number[]>([]);
  const [roundHistory, setRoundHistory] = useState<RoundEntry[]>([]);
  const [currentResult, setCurrentResult] = useState<ReturnType<typeof calculateScore> | null>(null);
  const [summaryReported, setSummaryReported] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const [socketId, setSocketId] = useState('');
  const [playerName, setPlayerName] = useState(() => readPlayerNameFromUrl() || 'Player');
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [multiError, setMultiError] = useState('');
  const [multiSnapshot, setMultiSnapshot] = useState<MultiSnapshot | null>(null);
  const [multiGuess, setMultiGuess] = useState<HSB>({ h: 180, s: 50, b: 50 });
  const [clockNow, setClockNow] = useState(Date.now());
  const [colorBlindMode, setColorBlindMode] = useState(false);

  const wsUrl = (import.meta.env.VITE_WS_URL as string | undefined) || window.location.origin;

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const fromParent = readPlayerName(event.data);
      if (fromParent) {
        setPlayerName(fromParent);
      }
    };

    window.addEventListener('message', onMessage);

    if (window.parent !== window) {
      window.parent.postMessage({ type: 'REQUEST_PLAYER_INFO' }, window.location.origin);
    }

    return () => window.removeEventListener('message', onMessage);
  }, []);

  useEffect(() => {
    if (mode !== 'MULTIPLAYER') {
      return;
    }

    const socket = io(wsUrl, {
      path: '/chroma-memory-ws/',
      transports: ['websocket'],
      reconnectionAttempts: 3,
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      setSocketId(socket.id || '');
      setMultiError('');
      playConnectionSound();
    });

    socket.on('disconnect', () => {
      setSocketId('');
    });

    socket.on('room_snapshot', (snapshot: MultiSnapshot) => {
      setMultiSnapshot(snapshot);
      setMultiError('');
    });

    socket.on('room_error', (payload: { message?: string }) => {
      setMultiError(payload?.message || 'Room action failed.');
    });

    return () => {
      socket.emit('leave_room');
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
      setMultiSnapshot(null);
      setMultiError('');
      setRoomCodeInput('');
    };
  }, [mode, wsUrl]);

  useEffect(() => {
    if (mode !== 'MULTIPLAYER') {
      return;
    }
    const timer = setInterval(() => setClockNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, [mode]);

  useEffect(() => {
    const phase = multiSnapshot?.phase;
    if (phase === 'MEMORIZE') {
      setMultiGuess({ h: 180, s: 50, b: 50 });
    }
  }, [multiSnapshot?.phase]);

  const startSingleRound = useCallback(() => {
    setTargetColor(getRandomHSB());
    setGuessColor({ h: 180, s: 50, b: 50 });
    setSingleTimeLeft(MEMORIZE_TIME);
    setSinglePhase('MEMORIZE');
  }, []);

  const postSingleAccuracy = useCallback((percentage: number) => {
    if (window.parent === window) {
      return;
    }

    window.parent.postMessage(
      {
        type: 'GAME_EVENT',
        event: 'GAME_STATS',
        data: {
          mode: 'singleplayer',
          accuracyPercentage: Number(percentage.toFixed(2)),
        },
      },
      window.location.origin,
    );
  }, []);

  useEffect(() => {
    let timer: number | undefined;

    if (singlePhase === 'MEMORIZE' && singleTimeLeft > 0) {
      timer = window.setInterval(() => {
        setSingleTimeLeft((prev) => (prev <= 50 ? 0 : prev - 50));
      }, 50);
    }

    if (singlePhase === 'MEMORIZE' && singleTimeLeft <= 0) {
      setSinglePhase('GUESS');
    }

    return () => {
      if (timer) window.clearInterval(timer);
    };
  }, [singlePhase, singleTimeLeft]);

  useEffect(() => {
    if (singlePhase !== 'SUMMARY' || summaryReported || scores.length !== TOTAL_ROUNDS) {
      return;
    }

    const avg = scores.reduce((sum, value) => sum + value, 0) / TOTAL_ROUNDS;
    const accuracy = (avg / 10) * 100;
    postSingleAccuracy(accuracy);
    setSummaryReported(true);
  }, [singlePhase, summaryReported, scores, postSingleAccuracy]);

  const averageScore = useMemo(() => {
    if (scores.length === 0) return '0.00';
    return (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2);
  }, [scores]);

  const averageAccuracy = useMemo(() => {
    if (scores.length === 0) return '0.00';
    const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
    return ((avg / 10) * 100).toFixed(2);
  }, [scores]);

  const nextSinglePhase = () => {
    if (singlePhase === 'START') {
      playPhaseTransition();
      setSingleRound(1);
      setScores([]);
      setRoundHistory([]);
      setCurrentResult(null);
      setSummaryReported(false);
      startSingleRound();
      return;
    }

    if (singlePhase === 'GUESS') {
      playButtonClick();
      const result = calculateScore(targetColor, guessColor);
      setCurrentResult(result);
      setScores((prev) => [...prev, result.finalScore]);
      setRoundHistory((prev) => [...prev, { target: { ...targetColor }, guess: { ...guessColor }, result }]);
      setSinglePhase('RESULT');
      if (result.finalScore === 10) {
        playPerfectScore();
        confetti({ particleCount: 150, spread: 80, origin: { y: 0.6 }, colors: ['#FFD700', '#FFA500', '#FF6347', '#FF1493'] });
      } else if (result.finalScore >= 8) {
        playScoreReveal(result.finalScore);
        confetti({ particleCount: 80, spread: 60, origin: { y: 0.6 }, colors: ['#C0C0C0', '#E8E8E8', '#FFD700'] });
      } else if (result.finalScore >= 6) {
        playScoreReveal(result.finalScore);
        confetti({ particleCount: 50, spread: 50, origin: { y: 0.6 }, colors: ['#CD7F32', '#D2691E', '#F4A460'] });
      } else {
        playScoreReveal(result.finalScore);
      }
      return;
    }

    if (singlePhase === 'RESULT') {
      playPhaseTransition();
      if (singleRound < TOTAL_ROUNDS) {
        setSingleRound((prev) => prev + 1);
        startSingleRound();
      } else {
        setSinglePhase('SUMMARY');
      }
      return;
    }

    if (singlePhase === 'SUMMARY') {
      playButtonClick();
      setSinglePhase('START');
      return;
    }
  };

  const myPlayer = useMemo(() => {
    return multiSnapshot?.players.find((player) => player.id === socketId) || null;
  }, [multiSnapshot?.players, socketId]);

  const iAmHost = Boolean(myPlayer && multiSnapshot?.hostId === myPlayer.id);
  const hasSubmitted = Boolean(socketId && multiSnapshot?.submittedPlayerIds.includes(socketId));

  const createRoom = () => {
    playButtonClick();
    setMultiError('');
    socketRef.current?.emit('create_room', { playerName });
  };

  const joinRoom = () => {
    playButtonClick();
    setMultiError('');
    socketRef.current?.emit('join_room', {
      roomCode: roomCodeInput.trim().toUpperCase(),
      playerName,
    });
  };

  const leaveRoom = () => {
    socketRef.current?.emit('leave_room');
    setMultiSnapshot(null);
    setRoomCodeInput('');
  };

  const startMultiplayerGame = () => {
    playPhaseTransition();
    socketRef.current?.emit('start_game');
  };

  const submitMultiplayerGuess = () => {
    if (hasSubmitted) return;
    playButtonClick();
    socketRef.current?.emit('submit_guess', multiGuess);
  };

  const resetToLobby = () => {
    playButtonClick();
    socketRef.current?.emit('rematch_to_lobby');
  };

  if (mode === 'MENU') {
    return (
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.3 }}
        className="min-h-screen bg-gradient-to-br from-zinc-950 via-zinc-900 to-zinc-950 text-zinc-100 flex flex-col items-center justify-center p-6"
      >
        <div className="w-full max-w-md space-y-6">
          <motion.h1 
            initial={{ y: -20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.1, duration: 0.5 }}
            className="text-5xl font-black italic tracking-tight text-center"
          >
            Chroma Memory
          </motion.h1>
          <motion.p 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.2, duration: 0.5 }}
            className="text-center text-zinc-400"
          >
            Play solo or challenge friends in live multiplayer rooms.
          </motion.p>
          <motion.button
            type="button"
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.3, duration: 0.5 }}
            whileHover={{ scale: 1.05, backgroundColor: '#f4f4f5' }}
            whileTap={{ scale: 0.95 }}
            onClick={() => {
              playButtonClick();
              setSinglePhase('START');
              setMode('SINGLEPLAYER');
            }}
            className="w-full rounded-xl bg-zinc-100 text-zinc-950 font-semibold py-4 transition-all"
          >
            Start Singleplayer
          </motion.button>
          <motion.button
            type="button"
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.4, duration: 0.5 }}
            whileHover={{ scale: 1.05, borderColor: '#a1a1aa' }}
            whileTap={{ scale: 0.95 }}
            onClick={() => {
              playButtonClick();
              setMode('MULTIPLAYER');
            }}
            className="w-full rounded-xl border border-zinc-400 text-zinc-100 font-semibold py-4 transition-all"
          >
            Multiplayer Rooms
          </motion.button>
          <motion.div
            initial={{ y: 20, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.5, duration: 0.5 }}
            className="flex items-center justify-center gap-3 pt-2"
          >
            <motion.button
              type="button"
              onClick={() => {
                playButtonClick();
                setColorBlindMode((prev) => !prev);
              }}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all border ${
                colorBlindMode
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                  : 'bg-zinc-800/50 border-zinc-700 text-zinc-400 hover:text-zinc-300'
              }`}
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              aria-label={colorBlindMode ? 'Color blind patterns enabled' : 'Color blind patterns disabled'}
              aria-pressed={colorBlindMode}
            >
              {colorBlindMode ? <Eye size={16} /> : <EyeOff size={16} />}
              Color Blind Patterns {colorBlindMode ? 'On' : 'Off'}
            </motion.button>
          </motion.div>
        </div>
      </motion.div>
    );
  }

  if (mode === 'MULTIPLAYER') {
    const phase = multiSnapshot?.phase || 'LOBBY';
    const memorizeLeft = msLeft(multiSnapshot?.memorizeEndsAt || null, clockNow);
    const guessLeft = msLeft(multiSnapshot?.guessEndsAt || null, clockNow);
    const immersivePhase = phase === 'MEMORIZE' || phase === 'GUESS' || phase === 'RESULT';
    const myRoundResult = multiSnapshot?.lastRoundResult?.results.find((result) => result.playerId === socketId) || null;

    if (multiSnapshot && immersivePhase) {
      const resultGuessColor = myRoundResult?.guess || { h: 0, s: 0, b: 18 };

      return (
        <div className="min-h-screen text-zinc-100 relative overflow-hidden">
          {phase === 'MEMORIZE' && multiSnapshot.targetColor ? (
            <div className="absolute inset-0" style={{ backgroundColor: hsbToCss(multiSnapshot.targetColor) }} />
          ) : null}

          {phase === 'GUESS' ? (
            <div className="absolute inset-0" style={{ backgroundColor: hsbToCss(multiGuess) }} />
          ) : null}

          {phase === 'RESULT' && multiSnapshot.lastRoundResult ? (
            <div className="absolute inset-0 flex flex-col">
              <div className="relative flex-1" style={{ backgroundColor: hsbToCss(resultGuessColor) }}>
                {colorBlindMode && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{ background: getColorPattern(resultGuessColor.h) }}
                    aria-hidden="true"
                  />
                )}
                <div className="absolute bottom-3 inset-x-0 flex justify-center pointer-events-none">
                  <span className="rounded-full border border-white/30 bg-black/55 backdrop-blur-sm px-5 py-2 text-sm font-semibold uppercase tracking-widest text-white/90">
                    Your Guess
                  </span>
                </div>
              </div>
              <div className="relative flex-1" style={{ backgroundColor: hsbToCss(multiSnapshot.lastRoundResult.target) }}>
                {colorBlindMode && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{ background: getColorPattern(multiSnapshot.lastRoundResult.target.h) }}
                    aria-hidden="true"
                  />
                )}
                <div className="absolute top-3 inset-x-0 flex justify-center pointer-events-none">
                  <span className="rounded-full border border-white/30 bg-black/55 backdrop-blur-sm px-5 py-2 text-sm font-semibold uppercase tracking-widest text-white/90">
                    Target Color
                  </span>
                </div>
              </div>
            </div>
          ) : null}

          <div className="absolute inset-0 bg-black/35" />

          <div className="relative z-10 min-h-screen p-4 sm:p-6 flex flex-col">
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/40 backdrop-blur-xl px-4 py-3 shadow-2xl shadow-black/30">
              <button type="button" onClick={leaveRoom} className="rounded-lg border border-white/20 px-3 py-1.5 text-sm hover:bg-white/10 transition-colors backdrop-blur-sm focus:ring-2 focus:ring-white/50 focus:outline-none">
                Leave Room
              </button>
              <div className="text-xs sm:text-sm text-zinc-200 font-mono font-semibold">Room {multiSnapshot.code}</div>
              <div className="flex items-center gap-3">
                <motion.button
                  type="button"
                  onClick={() => setColorBlindMode((prev) => !prev)}
                  className={`p-2 rounded-lg transition-all border ${
                    colorBlindMode
                      ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                      : 'bg-black/30 border-white/10 text-zinc-400 hover:text-zinc-300'
                  }`}
                  whileHover={{ scale: 1.1 }}
                  whileTap={{ scale: 0.95 }}
                  aria-label={colorBlindMode ? 'Color blind patterns enabled' : 'Color blind patterns disabled'}
                  aria-pressed={colorBlindMode}
                  title="Toggle color blind patterns"
                >
                  {colorBlindMode ? <Eye size={18} /> : <EyeOff size={18} />}
                </motion.button>
                <div className="text-xs sm:text-sm text-zinc-200 font-mono font-semibold">Round {multiSnapshot.round}/{multiSnapshot.totalRounds}</div>
                <div className="flex gap-1">
                  {Array.from({ length: multiSnapshot.totalRounds }).map((_, i) => (
                    <motion.div
                      key={i}
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      transition={{ delay: i * 0.05 }}
                      className={`w-2 h-2 rounded-full ${i < multiSnapshot.round ? 'bg-zinc-100 shadow-lg shadow-zinc-100/50' : 'bg-zinc-600'}`}
                    />
                  ))}
                </div>
              </div>
            </div>

            <AnimatePresence mode="wait">
              {phase === 'MEMORIZE' && (
                <motion.div 
                  key="multi-memorize"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  transition={{ duration: 0.3 }}
                  className="flex-1 flex items-center justify-center"
                >
                  <div className="text-center rounded-3xl border border-white/10 bg-black/40 backdrop-blur-2xl px-10 py-8 shadow-2xl shadow-black/40">
                    <motion.h2 
                      initial={{ opacity: 0, y: -10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.1 }}
                      className="text-4xl sm:text-5xl font-black italic tracking-tight text-white drop-shadow-lg"
                    >
                      Memorize
                    </motion.h2>
                    <motion.p 
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: 0.2 }}
                      className="text-lg mt-3 text-zinc-200 font-mono font-semibold drop-shadow-md"
                    >
                      {(memorizeLeft / 1000).toFixed(2)}s
                    </motion.p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence mode="wait">
              {phase === 'GUESS' && (
                <motion.div 
                  key="multi-guess"
                  initial={{ opacity: 0, y: 50 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 50 }}
                  transition={{ duration: 0.3 }}
                  className="mt-auto w-full max-w-2xl mx-auto rounded-3xl border border-white/15 bg-black/45 backdrop-blur-3xl p-6 sm:p-8 space-y-6 shadow-2xl shadow-black/50"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-2xl font-bold italic text-white drop-shadow-lg">Recreate The Color</h2>
                    <div className="text-sm text-zinc-200 font-mono font-semibold">{(guessLeft / 1000).toFixed(2)}s</div>
                  </div>
                  <div className="space-y-4">
                    <ColorSlider
                      label="Hue"
                      value={multiGuess.h}
                      min={0}
                      max={360}
                      unit="°"
                      onChange={(h) => setMultiGuess((prev) => ({ ...prev, h }))}
                      gradient="linear-gradient(to right, #f00 0%, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00 100%)"
                    />
                    <ColorSlider
                      label="Saturation"
                      value={multiGuess.s}
                      min={0}
                      max={100}
                      unit="%"
                      onChange={(s) => setMultiGuess((prev) => ({ ...prev, s }))}
                      gradient={`linear-gradient(to right, hsl(${multiGuess.h}, 0%, ${multiGuess.b}%), hsl(${multiGuess.h}, 100%, ${multiGuess.b}%))`}
                    />
                    <ColorSlider
                      label="Brightness"
                      value={multiGuess.b}
                      min={0}
                      max={100}
                      unit="%"
                      onChange={(b) => setMultiGuess((prev) => ({ ...prev, b }))}
                      gradient={`linear-gradient(to right, #000, hsl(${multiGuess.h}, ${multiGuess.s}%, 50%), #fff)`}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-sm text-zinc-300 font-medium">Submitted {multiSnapshot.submissionsCount}/{multiSnapshot.players.length}</div>
                    <motion.button
                      type="button"
                      onClick={submitMultiplayerGuess}
                      disabled={hasSubmitted}
                      className="rounded-lg bg-zinc-100 text-zinc-950 px-4 py-2.5 font-semibold disabled:opacity-50 flex items-center gap-2"
                      whileHover={{ scale: 1.05, backgroundColor: '#f4f4f5' }}
                      whileTap={{ scale: 0.95 }}
                    >
                      <Check size={16} /> {hasSubmitted ? 'Submitted' : 'Submit Guess'}
                    </motion.button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence mode="wait">
              {phase === 'RESULT' && multiSnapshot.lastRoundResult ? (
                <motion.div 
                  key="multi-result"
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  transition={{ duration: 0.3 }}
                  className="mt-auto w-full max-w-2xl mx-auto rounded-2xl border border-white/15 bg-black/45 backdrop-blur-3xl p-4 space-y-3 max-h-[26vh] overflow-y-auto shadow-2xl shadow-black/50"
                >
                  <h2 className="text-lg font-bold italic leading-tight text-white drop-shadow-lg">Round {multiSnapshot.lastRoundResult.round} Result</h2>
                  <div className="text-xs text-zinc-200 leading-tight font-mono">
                    {myRoundResult?.noSubmission
                      ? 'No submission this round, score is 0.'
                      : `Your score: ${myRoundResult?.score.toFixed(2) || '0.00'}${myRoundResult?.deltaE !== null ? `, Delta E ${myRoundResult?.deltaE}` : ''}`}
                  </div>
                  <div className="space-y-2 max-h-20 overflow-auto pr-1">
                    {multiSnapshot.lastRoundResult.results.map((result, index) => (
                      <motion.div 
                        key={result.playerId} 
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: index * 0.05 }}
                        className="rounded-md border border-white/15 bg-black/35 px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div>
                          <div className="font-semibold text-xs leading-tight text-zinc-200">{result.name}{result.playerId === socketId ? ' (You)' : ''}</div>
                        </div>
                        <div className="text-sm font-bold text-white font-mono">{result.score.toFixed(2)}</div>
                      </motion.div>
                    ))}
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        </div>
      );
    }

    return (
      <motion.div 
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.3 }}
        className="min-h-screen bg-gradient-to-br from-zinc-950 via-zinc-900 to-zinc-950 text-zinc-100 p-4 sm:p-6"
      >
        <div className="mx-auto w-full max-w-5xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <motion.button
              type="button"
              onClick={() => setMode('MENU')}
              aria-label="Back to main menu"
              className="rounded-lg border border-zinc-700 px-4 py-2 text-sm hover:bg-zinc-800 transition-colors focus:ring-2 focus:ring-zinc-500 focus:outline-none"
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
            >
              Back
            </motion.button>
            <div className="text-sm text-zinc-400 font-medium">Name: <span className="text-zinc-200">{playerName}</span></div>
            <div className="flex items-center gap-3">
              <motion.button
                type="button"
                onClick={() => setColorBlindMode((prev) => !prev)}
                className={`p-2 rounded-lg transition-all border ${
                  colorBlindMode
                    ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                    : 'bg-zinc-800/50 border-zinc-700 text-zinc-400 hover:text-zinc-300'
                }`}
                whileHover={{ scale: 1.1 }}
                whileTap={{ scale: 0.95 }}
                aria-label={colorBlindMode ? 'Color blind patterns enabled' : 'Color blind patterns disabled'}
                aria-pressed={colorBlindMode}
                title="Toggle color blind patterns"
              >
                {colorBlindMode ? <Eye size={18} /> : <EyeOff size={18} />}
              </motion.button>
              {!socketId && mode === 'MULTIPLAYER' && !multiSnapshot && (
                <motion.span
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="flex items-center gap-1.5 text-xs text-amber-300"
                >
                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" aria-hidden="true" />
                  Connecting...
                </motion.span>
              )}
              <div className="text-sm text-zinc-400 font-medium">
                {multiSnapshot ? `Room ${multiSnapshot.code}` : 'Not in room'}
              </div>
            </div>
          </div>

          {multiError ? (
            <motion.div 
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-lg bg-red-950/80 border border-red-800/50 px-4 py-3 text-red-200 shadow-lg shadow-red-900/20 backdrop-blur-sm"
            >
              {multiError}
            </motion.div>
          ) : null}

          {!multiSnapshot && (
            <div className="grid gap-4 md:grid-cols-2">
              <motion.div 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.1 }}
                className="rounded-2xl border border-zinc-800/50 bg-zinc-900/80 backdrop-blur-sm p-6 space-y-4 shadow-2xl shadow-black/30"
              >
                <h2 className="text-xl font-bold text-white">Create Room</h2>
                <p className="text-sm text-zinc-400 leading-relaxed">Host a room and share the code with friends.</p>
                <motion.button 
                  type="button" 
                  onClick={createRoom} 
                  className="w-full rounded-lg bg-zinc-100 text-zinc-950 py-3 font-semibold"
                  whileHover={{ scale: 1.05, backgroundColor: '#f4f4f5' }}
                  whileTap={{ scale: 0.95 }}
                >
                  Create Room
                </motion.button>
              </motion.div>

              <motion.div 
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.2 }}
                className="rounded-2xl border border-zinc-800/50 bg-zinc-900/80 backdrop-blur-sm p-6 space-y-4 shadow-2xl shadow-black/30"
              >
                <h2 className="text-xl font-bold text-white">Join Room</h2>
                <input
                  value={roomCodeInput}
                  onChange={(event) => setRoomCodeInput(event.target.value.toUpperCase())}
                  placeholder="ROOM CODE"
                  className="w-full rounded-lg bg-zinc-800/80 border border-zinc-700 px-4 py-3 uppercase tracking-widest text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-zinc-500 focus:border-transparent transition-all"
                />
                <motion.button
                  type="button"
                  onClick={joinRoom}
                  disabled={!roomCodeInput.trim()}
                  className="w-full rounded-lg border border-zinc-300 py-3 font-semibold disabled:opacity-50 text-zinc-100"
                  whileHover={{ scale: 1.05, borderColor: '#a1a1aa' }}
                  whileTap={{ scale: 0.95 }}
                >
                  Join Room
                </motion.button>
              </motion.div>
            </div>
          )}

          {multiSnapshot && (
            <div className="space-y-4">
              <motion.div 
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="rounded-2xl border border-zinc-800/50 bg-zinc-900/80 backdrop-blur-sm p-5 shadow-2xl shadow-black/30"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-zinc-300 font-medium"><Users size={18} /> Players ({multiSnapshot.players.length}/5)</div>
                  <div className="text-sm text-zinc-400 font-mono">Round {multiSnapshot.round}/{multiSnapshot.totalRounds}</div>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {multiSnapshot.players.map((player, index) => (
                    <motion.div 
                      key={player.id} 
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ delay: index * 0.05 }}
                      className="rounded-lg border border-zinc-700/50 bg-zinc-800/80 px-3 py-2 flex items-center justify-between"
                    >
                      <div>
                        <div className="font-semibold text-zinc-200">{player.name}{player.id === socketId ? ' (You)' : ''}</div>
                        <div className="text-xs text-zinc-400 font-mono">Score: {player.totalScore.toFixed(2)}</div>
                      </div>
                      {player.isHost ? <span className="text-xs text-amber-300 font-bold tracking-wider">HOST</span> : null}
                    </motion.div>
                  ))}
                </div>
              </motion.div>

              {phase === 'LOBBY' && (
                <motion.div 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="rounded-2xl border border-zinc-800/50 bg-zinc-900/80 backdrop-blur-sm p-6 space-y-4 shadow-2xl shadow-black/30"
                >
                  <h2 className="text-2xl font-bold text-white">Room Lobby</h2>
                  <p className="text-zinc-400 text-sm leading-relaxed">Game starts with 2-5 players. Joining is locked once the host starts.</p>
                  <div className="flex gap-3">
                    <motion.button 
                      type="button" 
                      onClick={leaveRoom}
                      aria-label="Leave multiplayer room"
                      className="rounded-lg border border-zinc-400 px-4 py-3 hover:bg-zinc-800 transition-colors focus:ring-2 focus:ring-zinc-500 focus:outline-none"
                      whileHover={{ scale: 1.05 }}
                      whileTap={{ scale: 0.95 }}
                    >
                      Leave Room
                    </motion.button>
                    {iAmHost ? (
                      <motion.button
                        type="button"
                        onClick={startMultiplayerGame}
                        disabled={multiSnapshot.players.length < 2}
                        aria-label="Start multiplayer match"
                        className="rounded-lg bg-zinc-100 text-zinc-950 px-4 py-3 disabled:opacity-50 font-semibold focus:ring-2 focus:ring-zinc-500 focus:outline-none"
                        whileHover={{ scale: 1.05, backgroundColor: '#f4f4f5' }}
                        whileTap={{ scale: 0.95 }}
                      >
                        Start Match
                      </motion.button>
                    ) : (
                      <motion.div 
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        className="px-4 py-3 text-zinc-400 flex items-center gap-2"
                      >
                        <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                        Waiting for host to start...
                      </motion.div>
                    )}
                  </div>
                </motion.div>
              )}

              {phase === 'MEMORIZE' && multiSnapshot.targetColor && (
                <motion.div 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="rounded-2xl border border-zinc-800/50 bg-zinc-900/80 backdrop-blur-sm p-6 space-y-4 shadow-2xl shadow-black/30"
                >
                  <h2 className="text-xl font-bold text-white">Memorize This Color</h2>
                  <motion.div 
                    initial={{ scale: 0.9 }}
                    animate={{ scale: 1 }}
                    className="h-52 rounded-xl border border-zinc-700/50 shadow-2xl shadow-black/20" 
                    style={{ backgroundColor: hsbToCss(multiSnapshot.targetColor) }} 
                  />
                  <div className="text-sm text-zinc-300 font-mono font-semibold">Time: {(memorizeLeft / 1000).toFixed(2)}s</div>
                </motion.div>
              )}

              {phase === 'GUESS' && (
                <motion.div 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="rounded-2xl border border-zinc-800/50 bg-zinc-900/80 backdrop-blur-sm p-6 space-y-4 shadow-2xl shadow-black/30"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-bold text-white">Recreate the Color</h2>
                    <div className="text-sm text-zinc-300 font-mono font-semibold">{(guessLeft / 1000).toFixed(2)}s left</div>
                  </div>
                  <div className="space-y-4">
                    <ColorSlider
                      label="Hue"
                      value={multiGuess.h}
                      min={0}
                      max={360}
                      unit="°"
                      onChange={(h) => setMultiGuess((prev) => ({ ...prev, h }))}
                      gradient="linear-gradient(to right, #f00 0%, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00 100%)"
                    />
                    <ColorSlider
                      label="Saturation"
                      value={multiGuess.s}
                      min={0}
                      max={100}
                      unit="%"
                      onChange={(s) => setMultiGuess((prev) => ({ ...prev, s }))}
                      gradient={`linear-gradient(to right, hsl(${multiGuess.h}, 0%, ${multiGuess.b}%), hsl(${multiGuess.h}, 100%, ${multiGuess.b}%))`}
                    />
                    <ColorSlider
                      label="Brightness"
                      value={multiGuess.b}
                      min={0}
                      max={100}
                      unit="%"
                      onChange={(b) => setMultiGuess((prev) => ({ ...prev, b }))}
                      gradient={`linear-gradient(to right, #000, hsl(${multiGuess.h}, ${multiGuess.s}%, 50%), #fff)`}
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="text-sm text-zinc-400 font-medium">Submitted: {multiSnapshot.submissionsCount}/{multiSnapshot.players.length}</div>
                    <motion.button
                      type="button"
                      onClick={submitMultiplayerGuess}
                      disabled={hasSubmitted}
                      className="rounded-lg bg-zinc-100 text-zinc-950 px-4 py-3 font-semibold disabled:opacity-50 flex items-center gap-2"
                      whileHover={{ scale: 1.05, backgroundColor: '#f4f4f5' }}
                      whileTap={{ scale: 0.95 }}
                    >
                      <Check size={16} /> {hasSubmitted ? 'Submitted' : 'Submit Guess'}
                    </motion.button>
                  </div>
                </motion.div>
              )}

              {phase === 'RESULT' && multiSnapshot.lastRoundResult && (
                <motion.div 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="rounded-2xl border border-zinc-800/50 bg-zinc-900/80 backdrop-blur-sm p-6 space-y-4 shadow-2xl shadow-black/30"
                >
                  <h2 className="text-xl font-bold text-white">Round {multiSnapshot.lastRoundResult.round} Results</h2>
                  <div className="h-24 rounded-lg border border-zinc-700/50 shadow-lg shadow-black/20" style={{ backgroundColor: hsbToCss(multiSnapshot.lastRoundResult.target) }} />
                  <div className="space-y-2">
                    {multiSnapshot.lastRoundResult.results.map((result, index) => (
                      <motion.div 
                        key={result.playerId} 
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: index * 0.05 }}
                        className="rounded-lg bg-zinc-800/80 border border-zinc-700/50 px-3 py-2 flex items-center justify-between"
                      >
                        <div>
                          <div className="font-semibold text-zinc-200">{result.name}</div>
                          <div className="text-xs text-zinc-400 font-mono">{result.noSubmission ? 'No submission (0)' : `Delta E ${result.deltaE}`}</div>
                        </div>
                        <div className="text-lg font-bold text-white font-mono">{result.score.toFixed(2)}</div>
                      </motion.div>
                    ))}
                  </div>
                  <p className="text-sm text-zinc-400 italic">All players see this result simultaneously.</p>
                </motion.div>
              )}

              {phase === 'SUMMARY' && multiSnapshot.summary && (
                <motion.div 
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="rounded-2xl border border-zinc-800/50 bg-zinc-900/80 backdrop-blur-sm p-6 space-y-5 shadow-2xl shadow-black/30"
                >
                  <motion.h2 
                    initial={{ y: -10 }}
                    animate={{ y: 0 }}
                    className="text-3xl font-black italic text-white drop-shadow-lg"
                  >
                    Multiplayer Summary
                  </motion.h2>
                  <div className="space-y-2">
                    {multiSnapshot.summary.ranking.map((row, index) => (
                      <motion.div 
                        key={row.playerId} 
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: index * 0.05 }}
                        className="rounded-lg bg-zinc-800/80 border border-zinc-700/50 px-3 py-2 flex items-center justify-between"
                      >
                        <div>
                          <div className="font-semibold text-zinc-200">#{index + 1} {row.name}</div>
                          <div className="text-xs text-zinc-400 font-mono">Avg {row.averageScore.toFixed(2)} / round</div>
                        </div>
                        <div className="text-xl font-bold text-white font-mono">{row.totalScore.toFixed(2)}</div>
                      </motion.div>
                    ))}
                  </div>

                  <div className="flex gap-3">
                    <motion.button 
                      type="button" 
                      onClick={leaveRoom}
                      aria-label="Leave room and return to multiplayer menu"
                      className="rounded-lg border border-zinc-300 px-4 py-3 hover:bg-zinc-800 transition-colors focus:ring-2 focus:ring-zinc-500 focus:outline-none"
                      whileHover={{ scale: 1.05 }}
                      whileTap={{ scale: 0.95 }}
                    >
                      Leave Room
                    </motion.button>
                    {iAmHost ? (
                      <motion.button 
                        type="button" 
                        onClick={resetToLobby}
                        aria-label="Return to lobby for rematch"
                        className="rounded-lg bg-zinc-100 text-zinc-950 px-4 py-3 font-semibold focus:ring-2 focus:ring-zinc-500 focus:outline-none"
                        whileHover={{ scale: 1.05, backgroundColor: '#f4f4f5' }}
                        whileTap={{ scale: 0.95 }}
                      >
                        Rematch to Lobby
                      </motion.button>
                    ) : null}
                  </div>
                </motion.div>
              )}
            </div>
          )}
        </div>
      </motion.div>
    );
  }

  return (
    <div className="min-h-screen text-zinc-100 relative overflow-hidden">
      {singlePhase === 'MEMORIZE' ? (
        <div className="absolute inset-0" style={{ backgroundColor: hsbToCss(targetColor) }} />
      ) : null}

      {singlePhase === 'GUESS' ? (
        <div className="absolute inset-0" style={{ backgroundColor: hsbToCss(guessColor) }} />
      ) : null}

      {singlePhase === 'RESULT' && currentResult ? (
        <div className="absolute inset-0 flex flex-col" role="img" aria-label={colorBlindMode ? `Color comparison: Your guess is ${getColorDescription(guessColor.h, guessColor.s, guessColor.b)}, target was ${getColorDescription(targetColor.h, targetColor.s, targetColor.b)}` : 'Color comparison: Your guess versus target color'}>
          <div className="relative flex-1" style={{ backgroundColor: hsbToCss(guessColor) }}>
            {colorBlindMode && (
              <div
                className="absolute inset-0 pointer-events-none"
                style={{ background: getColorPattern(guessColor.h) }}
                aria-hidden="true"
              />
            )}
            <div className="absolute bottom-3 inset-x-0 flex justify-center pointer-events-none">
              <span className="rounded-full border border-white/30 bg-black/55 backdrop-blur-sm px-5 py-2 text-sm font-semibold uppercase tracking-widest text-white/90">
                Your Guess
              </span>
            </div>
          </div>
          <div className="relative flex-1" style={{ backgroundColor: hsbToCss(targetColor) }}>
            {colorBlindMode && (
              <div
                className="absolute inset-0 pointer-events-none"
                style={{ background: getColorPattern(targetColor.h) }}
                aria-hidden="true"
              />
            )}
            <div className="absolute top-3 inset-x-0 flex justify-center pointer-events-none">
              <span className="rounded-full border border-white/30 bg-black/55 backdrop-blur-sm px-5 py-2 text-sm font-semibold uppercase tracking-widest text-white/90">
                Target Color
              </span>
            </div>
          </div>
        </div>
      ) : null}

      <div className={`absolute inset-0 ${singlePhase === 'START' || singlePhase === 'SUMMARY' ? 'bg-gradient-to-br from-zinc-950 via-zinc-900 to-zinc-950' : 'bg-black/35'}`} />

      <div className="relative z-10 min-h-screen p-4 sm:p-6 flex flex-col">
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/40 backdrop-blur-xl px-4 py-3 shadow-2xl shadow-black/30">
          <button type="button" onClick={() => setMode('MENU')} aria-label="Back to main menu" className="rounded-lg border border-white/20 px-3 py-1.5 text-sm hover:bg-white/10 transition-colors backdrop-blur-sm focus:ring-2 focus:ring-white/50 focus:outline-none">
            Back
          </button>
          <div className="text-xs sm:text-sm text-zinc-200">Singleplayer</div>
          <div className="flex items-center gap-3">
            <motion.button
              type="button"
              onClick={() => setColorBlindMode((prev) => !prev)}
              className={`p-2 rounded-lg transition-all border ${
                colorBlindMode
                  ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                  : 'bg-black/30 border-white/10 text-zinc-400 hover:text-zinc-300'
              }`}
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.95 }}
              aria-label={colorBlindMode ? 'Color blind patterns enabled' : 'Color blind patterns disabled'}
              aria-pressed={colorBlindMode}
              title="Toggle color blind patterns"
            >
              {colorBlindMode ? <Eye size={18} /> : <EyeOff size={18} />}
            </motion.button>
            <div className="text-xs sm:text-sm text-zinc-200">Round {singleRound}/{TOTAL_ROUNDS}</div>
            <div className="flex gap-1">
              {Array.from({ length: TOTAL_ROUNDS }).map((_, i) => (
                <motion.div
                  key={i}
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ delay: i * 0.05 }}
                  className={`w-2 h-2 rounded-full ${i < singleRound ? 'bg-zinc-100 shadow-lg shadow-zinc-100/50' : 'bg-zinc-600'}`}
                />
              ))}
            </div>
          </div>
        </div>

        <AnimatePresence mode="wait">
          {singlePhase === 'START' && (
            <motion.div 
              key="start"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              transition={{ duration: 0.3 }}
              className="flex-1 flex items-center justify-center"
            >
              <div className="w-full max-w-md rounded-3xl border border-white/10 bg-black/50 backdrop-blur-2xl p-8 space-y-6 shadow-2xl shadow-black/40">
                <h1 className="text-5xl font-black italic tracking-tight text-white drop-shadow-lg">Chroma Memory</h1>
                <div className="text-zinc-300 space-y-3 text-base leading-relaxed">
                  <p className="font-medium">Memorize the color for 5 seconds.</p>
                  <p className="font-medium">Recreate it with HSB sliders.</p>
                  <p className="font-medium">Five rounds. Score up to 10 each round.</p>
                </div>
                <motion.button 
                  onClick={nextSinglePhase}
                  aria-label="Start singleplayer game"
                  className="w-full rounded-xl bg-zinc-100 text-zinc-950 font-semibold py-4 focus:ring-2 focus:ring-white/50 focus:outline-none"
                  whileHover={{ scale: 1.05, backgroundColor: '#f4f4f5' }}
                  whileTap={{ scale: 0.95 }}
                >
                  Start Game
                </motion.button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence mode="wait">
          {singlePhase === 'MEMORIZE' && (
            <motion.div 
              key="memorize"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.3 }}
              className="flex-1 flex items-center justify-center"
            >
              <div className="text-center rounded-3xl border border-white/10 bg-black/40 backdrop-blur-2xl px-10 py-8 shadow-2xl shadow-black/40">
                <motion.h2 
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.1 }}
                  className="text-4xl sm:text-5xl font-black italic tracking-tight text-white drop-shadow-lg"
                >
                  Memorize
                </motion.h2>
                <motion.p 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.2 }}
                  className="text-lg mt-3 text-zinc-200 font-mono font-semibold drop-shadow-md"
                >
                  {(singleTimeLeft / 1000).toFixed(2)}s
                </motion.p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence mode="wait">
          {singlePhase === 'GUESS' && (
            <motion.div 
              key="guess"
              initial={{ opacity: 0, y: 50 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 50 }}
              transition={{ duration: 0.3 }}
              className="mt-auto w-full max-w-2xl mx-auto rounded-3xl border border-white/15 bg-black/45 backdrop-blur-3xl p-6 sm:p-8 space-y-6 shadow-2xl shadow-black/50"
            >
              <h2 className="text-2xl font-bold italic text-white drop-shadow-lg">Recreate The Color</h2>
              <div className="space-y-4">
                <ColorSlider
                  label="Hue"
                  value={guessColor.h}
                  min={0}
                  max={360}
                  unit="°"
                  onChange={(h) => setGuessColor((prev) => ({ ...prev, h }))}
                  gradient="linear-gradient(to right, #f00 0%, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00 100%)"
                />
                <ColorSlider
                  label="Saturation"
                  value={guessColor.s}
                  min={0}
                  max={100}
                  unit="%"
                  onChange={(s) => setGuessColor((prev) => ({ ...prev, s }))}
                  gradient={`linear-gradient(to right, hsl(${guessColor.h}, 0%, ${guessColor.b}%), hsl(${guessColor.h}, 100%, ${guessColor.b}%))`}
                />
                <ColorSlider
                  label="Brightness"
                  value={guessColor.b}
                  min={0}
                  max={100}
                  unit="%"
                  onChange={(b) => setGuessColor((prev) => ({ ...prev, b }))}
                  gradient={`linear-gradient(to right, #000, hsl(${guessColor.h}, ${guessColor.s}%, 50%), #fff)`}
                />
              </div>
              <motion.button 
                onClick={nextSinglePhase}
                aria-label="Submit color guess"
                className="w-full rounded-xl bg-zinc-100 text-zinc-950 py-4 font-semibold flex items-center justify-center gap-2 focus:ring-2 focus:ring-white/50 focus:outline-none"
                whileHover={{ scale: 1.05, backgroundColor: '#f4f4f5' }}
                whileTap={{ scale: 0.95 }}
              >
                Submit Guess <Check size={16} aria-hidden="true" />
              </motion.button>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence mode="wait">
          {singlePhase === 'RESULT' && currentResult && (
            <motion.div 
              key="result"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.3 }}
              className="mt-auto w-full max-w-2xl mx-auto rounded-2xl border border-white/15 bg-black/45 backdrop-blur-3xl p-4 space-y-3 max-h-[24vh] overflow-y-auto shadow-2xl shadow-black/50"
            >
              <h2 className="text-lg font-bold italic leading-tight text-white drop-shadow-lg">Round {singleRound} Result</h2>
              <motion.div 
                initial={{ scale: 0.5, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ delay: 0.1, type: "spring", stiffness: 200, damping: 15 }}
                className="text-4xl font-bold italic leading-none text-white font-mono"
              >
                <motion.span
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.2 }}
                >
                  {currentResult.finalScore.toFixed(2)}
                </motion.span>
              </motion.div>
              <div className="text-xs text-zinc-200 font-mono">Delta E {currentResult.deltaE} | Base {currentResult.baseScore}</div>
              <div className="hidden">
                <div className="rounded-lg border border-white/15 bg-black/35 p-2">Delta E: {currentResult.deltaE}</div>
                <div className="rounded-lg border border-white/15 bg-black/35 p-2">Base: {currentResult.baseScore}</div>
              </div>
              <motion.button 
                onClick={nextSinglePhase}
                aria-label={singleRound < TOTAL_ROUNDS ? 'Proceed to next round' : 'View game summary'}
                className="w-full rounded-lg border border-zinc-300 py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 bg-black/35 focus:ring-2 focus:ring-white/50 focus:outline-none"
                whileHover={{ scale: 1.05, backgroundColor: 'rgba(255,255,255,0.1)' }}
                whileTap={{ scale: 0.95 }}
              >
                {singleRound < TOTAL_ROUNDS ? 'Next Round' : 'Summary'} <ArrowRight size={16} aria-hidden="true" />
              </motion.button>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence mode="wait">
          {singlePhase === 'SUMMARY' && (
            <motion.div 
              key="summary"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.3 }}
              className="flex-1 flex items-center justify-center"
            >
              <div className="w-full max-w-md rounded-3xl border border-white/10 bg-black/50 backdrop-blur-2xl p-8 space-y-6 shadow-2xl shadow-black/40">
                <motion.div 
                  initial={{ y: -20, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ delay: 0.1 }}
                  className="text-center space-y-3"
                >
                  <motion.div
                    initial={{ rotate: -180, scale: 0 }}
                    animate={{ rotate: 0, scale: 1 }}
                    transition={{ delay: 0.2, type: "spring", stiffness: 200, damping: 15 }}
                  >
                    <Trophy size={56} className="mx-auto drop-shadow-2xl" />
                  </motion.div>
                  <h2 className="text-4xl font-black italic text-white drop-shadow-lg">Game Over</h2>
                </motion.div>
                <motion.div 
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.3 }}
                  className="text-center"
                >
                  <div className="text-5xl font-black italic text-white font-mono">{averageScore}</div>
                  <div className="text-sm text-zinc-400 uppercase tracking-wider font-semibold">Average Score</div>
                </motion.div>
                <motion.div 
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.4 }}
                  className="text-center"
                >
                  <div className="text-3xl font-bold text-white font-mono">{averageAccuracy}%</div>
                  <div className="text-sm text-zinc-400 uppercase tracking-wider font-semibold">Accuracy Percentage</div>
                </motion.div>
                <motion.div 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.5 }}
                  className="space-y-3 max-h-44 overflow-auto pr-1"
                >
                  {roundHistory.map((entry, index) => (
                    <motion.div 
                      key={`${entry.result.deltaE}-${index}`}
                      initial={{ opacity: 0, x: -20 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: 0.6 + (index * 0.05) }}
                      className="rounded-lg border border-white/15 bg-black/35 px-4 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="text-sm font-medium text-zinc-200">Round {index + 1}</div>
                      <div className="flex items-center gap-2" role="img" aria-label={colorBlindMode ? `Round ${index + 1}: Your ${getColorDescription(entry.guess.h, entry.guess.s, entry.guess.b)} vs Target ${getColorDescription(entry.target.h, entry.target.s, entry.target.b)}` : `Round ${index + 1}: Your color vs Target color`}>
                        <div className="w-5 h-5 rounded border border-white/20 relative overflow-hidden" title="Your guess">
                          <div className="absolute inset-0" style={{ backgroundColor: hsbToCss(entry.guess) }} />
                          {colorBlindMode && <div className="absolute inset-0" style={{ background: getColorPattern(entry.guess.h) }} aria-hidden="true" />}
                        </div>
                        <ArrowRight size={14} className="text-zinc-300" aria-hidden="true" />
                        <div className="w-5 h-5 rounded border border-white/20 relative overflow-hidden" title="Target">
                          <div className="absolute inset-0" style={{ backgroundColor: hsbToCss(entry.target) }} />
                          {colorBlindMode && <div className="absolute inset-0" style={{ background: getColorPattern(entry.target.h) }} aria-hidden="true" />}
                        </div>
                      </div>
                      <div className="text-sm font-semibold text-white font-mono">{entry.result.finalScore.toFixed(2)}</div>
                    </motion.div>
                  ))}
                </motion.div>
                <motion.button 
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.8 }}
                  onClick={nextSinglePhase}
                  aria-label="Play game again"
                  className="w-full rounded-xl border border-zinc-300 py-4 font-semibold flex items-center justify-center gap-2 bg-black/35 focus:ring-2 focus:ring-white/50 focus:outline-none"
                  whileHover={{ scale: 1.05, backgroundColor: 'rgba(255,255,255,0.1)' }}
                  whileTap={{ scale: 0.95 }}
                >
                  Play Again <RotateCcw size={16} aria-hidden="true" />
                </motion.button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
