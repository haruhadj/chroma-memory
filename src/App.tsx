import { useState, useEffect, useCallback } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Timer, RotateCcw, Play, Check, Trophy, ArrowRight } from "lucide-react";
import confetti from "canvas-confetti";
import { 
  HSB, 
  getRandomHSB, 
  hsbToCss, 
  calculateScore 
} from "./utils/colorUtils";
import ColorSlider from "./components/ColorSlider";

type GamePhase = "START" | "MEMORIZE" | "GUESS" | "RESULT" | "SUMMARY";

const TOTAL_ROUNDS = 5;
const MEMORIZE_TIME = 5;

export default function App() {
  const [phase, setPhase] = useState<GamePhase>("START");
  const [round, setRound] = useState(1);
  const [targetColor, setTargetColor] = useState<HSB>({ h: 0, s: 0, b: 0 });
  const [guessColor, setGuessColor] = useState<HSB>({ h: 180, s: 50, b: 50 });
  const [timeLeft, setTimeLeft] = useState(MEMORIZE_TIME);
  const [scores, setScores] = useState<number[]>([]);
  const [currentResult, setCurrentResult] = useState<ReturnType<typeof calculateScore> | null>(null);

  const startRound = useCallback(() => {
    const newTarget = getRandomHSB();
    setTargetColor(newTarget);
    setGuessColor({ h: 180, s: 50, b: 50 });
    setTimeLeft(MEMORIZE_TIME);
    setPhase("MEMORIZE");
  }, []);

  const nextPhase = () => {
    if (phase === "START") {
      setRound(1);
      setScores([]);
      startRound();
    } else if (phase === "MEMORIZE") {
      setPhase("GUESS");
    } else if (phase === "GUESS") {
      const result = calculateScore(targetColor, guessColor);
      setCurrentResult(result);
      setScores(prev => [...prev, result.finalScore]);
      setPhase("RESULT");
      if (result.finalScore === 10) {
        confetti({
          particleCount: 100,
          spread: 70,
          origin: { y: 0.6 }
        });
      }
    } else if (phase === "RESULT") {
      if (round < TOTAL_ROUNDS) {
        setRound(prev => prev + 1);
        startRound();
      } else {
        setPhase("SUMMARY");
      }
    } else if (phase === "SUMMARY") {
      setPhase("START");
    }
  };

  useEffect(() => {
    let timer: any;
    if (phase === "MEMORIZE" && timeLeft > 0) {
      timer = setInterval(() => {
        setTimeLeft(prev => prev - 1);
      }, 1000);
    } else if (phase === "MEMORIZE" && timeLeft === 0) {
      setPhase("GUESS");
    }
    return () => clearInterval(timer);
  }, [phase, timeLeft]);

  const averageScore = scores.length > 0 
    ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2) 
    : "0.00";

  return (
    <div className="min-h-screen text-zinc-100 flex flex-col items-center justify-center p-4 font-sans selection:bg-zinc-100 selection:text-zinc-950 relative overflow-hidden">
      {/* Dynamic Full-Screen Background */}
      <div className="fixed inset-0 z-0">
        <motion.div 
          className="absolute inset-0"
          animate={{ 
            backgroundColor: (phase === "MEMORIZE") ? hsbToCss(targetColor) : 
                             (phase === "GUESS") ? hsbToCss(guessColor) : 
                             (phase === "RESULT") ? "transparent" : "#09090b" 
          }}
          transition={{ duration: 0.4 }}
        />
        <AnimatePresence>
          {phase === "RESULT" && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 flex flex-col"
            >
              <div className="flex-1 relative">
                <div className="absolute inset-0" style={{ backgroundColor: hsbToCss(guessColor) }} />
                <div className="absolute top-6 left-6 z-10">
                  <span className="text-[10px] font-mono text-white/50 uppercase tracking-widest bg-black/40 px-3 py-1.5 rounded-full backdrop-blur-md border border-white/10">
                    Your Guess
                  </span>
                </div>
              </div>
              <div className="flex-1 relative">
                <div className="absolute inset-0" style={{ backgroundColor: hsbToCss(targetColor) }} />
                <div className="absolute bottom-6 left-6 z-10">
                  <span className="text-[10px] font-mono text-white/50 uppercase tracking-widest bg-black/40 px-3 py-1.5 rounded-full backdrop-blur-md border border-white/10">
                    Target
                  </span>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Background decoration (only visible in non-color phases) */}
      <AnimatePresence>
        {(phase === "START" || phase === "SUMMARY") && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.2 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 overflow-hidden pointer-events-none z-1"
          >
            <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-zinc-800 rounded-full blur-[120px]" />
            <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-zinc-900 rounded-full blur-[120px]" />
          </motion.div>
        )}
      </AnimatePresence>

      <main className="w-full max-w-md relative z-10 flex-1 flex flex-col justify-center py-12">
        <AnimatePresence mode="wait">
          {phase === "START" && (
            <motion.div
              key="start"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="text-center space-y-8"
            >
              <div className="space-y-2">
                <h1 className="text-4xl sm:text-5xl font-black tracking-tighter uppercase italic leading-none">
                  Chroma<br />Memory
                </h1>
                <p className="text-zinc-500 font-mono text-[10px] sm:text-xs uppercase tracking-widest">
                  Perceptual Color Challenge
                </p>
              </div>
              
              <div className="bg-zinc-900/50 border border-zinc-800 p-6 rounded-2xl space-y-4 text-sm text-zinc-400 leading-relaxed backdrop-blur-sm">
                <p>Memorize the color shown for 5 seconds.</p>
                <p>Recreate it using the HSB sliders.</p>
                <p>Scoring is based on human visual perception (CIEDE2000).</p>
              </div>

              <button
                onClick={nextPhase}
                className="group relative w-full py-4 bg-zinc-100 text-zinc-950 font-bold rounded-xl overflow-hidden transition-transform active:scale-95"
              >
                <span className="relative z-10 flex items-center justify-center gap-2">
                  START GAME <Play size={18} fill="currentColor" />
                </span>
                <motion.div 
                  className="absolute inset-0 bg-zinc-300 translate-y-full group-hover:translate-y-0 transition-transform"
                />
              </button>
            </motion.div>
          )}

          {phase === "MEMORIZE" && (
            <motion.div
              key="memorize"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-12 flex flex-col items-center"
            >
              <div className="w-full flex justify-between items-end bg-black/20 backdrop-blur-md p-6 rounded-3xl border border-white/10">
                <div>
                  <span className="text-xs font-mono text-zinc-300 uppercase tracking-widest">Round</span>
                  <div className="text-2xl font-bold">{round} / {TOTAL_ROUNDS}</div>
                </div>
                <div className="text-right">
                  <span className="text-xs font-mono text-zinc-300 uppercase tracking-widest">Time</span>
                  <div className="text-2xl font-mono font-bold flex items-center gap-2 justify-end">
                    <Timer size={20} className="text-zinc-300" />
                    {timeLeft}s
                  </div>
                </div>
              </div>

              <div className="text-center space-y-4">
                <h2 className="text-4xl font-black uppercase italic tracking-tighter drop-shadow-lg">
                  Memorize
                </h2>
                <p className="text-zinc-200 font-mono text-xs uppercase tracking-widest animate-pulse drop-shadow-md">
                  Focus on the hue and saturation
                </p>
              </div>
            </motion.div>
          )}

          {phase === "GUESS" && (
            <motion.div
              key="guess"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-6"
            >
              <div className="flex justify-between items-end bg-black/20 backdrop-blur-md p-6 rounded-3xl border border-white/10">
                <div>
                  <span className="text-xs font-mono text-zinc-300 uppercase tracking-widest">Round</span>
                  <div className="text-2xl font-bold">{round} / {TOTAL_ROUNDS}</div>
                </div>
                <div className="text-right">
                  <span className="text-xs font-mono text-zinc-300 uppercase tracking-widest">Status</span>
                  <div className="text-2xl font-bold italic uppercase tracking-tighter">Guessing</div>
                </div>
              </div>

              <div className="space-y-6 bg-black/40 backdrop-blur-xl p-6 rounded-3xl border border-white/10 shadow-2xl">
                <ColorSlider
                  label="Hue"
                  value={guessColor.h}
                  min={0}
                  max={360}
                  unit="°"
                  onChange={(h) => setGuessColor(prev => ({ ...prev, h }))}
                  gradient="linear-gradient(to right, #f00 0%, #ff0 17%, #0f0 33%, #0ff 50%, #00f 67%, #f0f 83%, #f00 100%)"
                />
                <ColorSlider
                  label="Saturation"
                  value={guessColor.s}
                  min={0}
                  max={100}
                  unit="%"
                  onChange={(s) => setGuessColor(prev => ({ ...prev, s }))}
                  gradient={`linear-gradient(to right, hsl(${guessColor.h}, 0%, ${guessColor.b}%), hsl(${guessColor.h}, 100%, ${guessColor.b}%))`}
                />
                <ColorSlider
                  label="Brightness"
                  value={guessColor.b}
                  min={0}
                  max={100}
                  unit="%"
                  onChange={(b) => setGuessColor(prev => ({ ...prev, b }))}
                  gradient={`linear-gradient(to right, #000, hsl(${guessColor.h}, ${guessColor.s}%, 50%), #fff)`}
                />
              </div>

              <button
                onClick={nextPhase}
                className="w-full py-4 bg-zinc-100 text-zinc-950 font-bold rounded-xl active:scale-95 transition-transform flex items-center justify-center gap-2 shadow-xl"
              >
                SUBMIT GUESS <Check size={18} />
              </button>
            </motion.div>
          )}

          {phase === "RESULT" && currentResult && (
            <motion.div
              key="result"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.05 }}
              className="space-y-6"
            >
              <div className="bg-black/30 backdrop-blur-xl p-8 rounded-3xl border border-white/10 shadow-2xl text-center space-y-2">
                <div className="text-7xl font-black italic tracking-tighter drop-shadow-lg">
                  {currentResult.finalScore.toFixed(2)}
                </div>
                <p className="text-zinc-200 font-mono text-xs uppercase tracking-widest drop-shadow-md">
                  {currentResult.feedback}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="bg-black/40 backdrop-blur-xl p-6 rounded-2xl border border-white/10 shadow-xl">
                  <div className="text-[10px] font-mono text-zinc-400 uppercase mb-1 tracking-widest">Delta E</div>
                  <div className="text-2xl font-bold">{currentResult.deltaE}</div>
                </div>
                <div className="bg-black/40 backdrop-blur-xl p-6 rounded-2xl border border-white/10 shadow-xl">
                  <div className="text-[10px] font-mono text-zinc-400 uppercase mb-1 tracking-widest">Base Score</div>
                  <div className="text-2xl font-bold">{currentResult.baseScore}</div>
                </div>
              </div>

              <button
                onClick={nextPhase}
                className="w-full py-5 bg-zinc-100 text-zinc-950 font-black rounded-2xl active:scale-95 transition-transform flex items-center justify-center gap-2 shadow-2xl uppercase tracking-wider"
              >
                {round < TOTAL_ROUNDS ? "Next Round" : "View Summary"} <ArrowRight size={20} />
              </button>
            </motion.div>
          )}

          {phase === "SUMMARY" && (
            <motion.div
              key="summary"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="text-center space-y-8"
            >
              <div className="space-y-4">
                <Trophy size={64} className="mx-auto text-zinc-100" />
                <div className="space-y-1">
                  <h2 className="text-4xl font-black uppercase italic tracking-tighter">Game Over</h2>
                  <p className="text-zinc-500 font-mono text-xs uppercase tracking-widest">Final Performance</p>
                </div>
              </div>

              <div className="bg-zinc-900/50 border border-zinc-800 rounded-3xl p-8 space-y-6">
                <div>
                  <div className="text-6xl font-black italic tracking-tighter">{averageScore}</div>
                  <div className="text-xs font-mono text-zinc-500 uppercase tracking-widest mt-2">Average Score</div>
                </div>

                <div className="flex justify-center gap-2">
                  {scores.map((s, i) => (
                    <div key={i} className="flex flex-col gap-1 items-center">
                      <div className="w-8 bg-zinc-800 rounded-full h-24 relative overflow-hidden">
                        <motion.div 
                          className="absolute bottom-0 left-0 right-0 bg-zinc-100"
                          initial={{ height: 0 }}
                          animate={{ height: `${s * 10}%` }}
                          transition={{ delay: i * 0.1, type: "spring" }}
                        />
                      </div>
                      <span className="text-[10px] font-mono text-zinc-600">{i + 1}</span>
                    </div>
                  ))}
                </div>
              </div>

              <button
                onClick={nextPhase}
                className="w-full py-4 border-2 border-zinc-100 text-zinc-100 font-bold rounded-xl active:scale-95 transition-transform flex items-center justify-center gap-2 hover:bg-zinc-100 hover:text-zinc-950"
              >
                PLAY AGAIN <RotateCcw size={18} />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Footer info */}
      <footer className="w-full max-w-md py-8 text-[10px] font-mono text-zinc-700 uppercase tracking-[0.2em] text-center relative z-10">
        CIEDE2000 Perceptual Engine v1.0
      </footer>
    </div>
  );
}
