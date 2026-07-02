let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext {
  if (!audioCtx) {
    audioCtx = new AudioContext();
  }
  return audioCtx;
}

export function playTone(frequency: number, duration: number, type: OscillatorType = 'sine', volume = 0.1) {
  try {
    const ctx = getAudioContext();
    const oscillator = ctx.createOscillator();
    const gainNode = ctx.createGain();

    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, ctx.currentTime);

    gainNode.gain.setValueAtTime(volume, ctx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + duration);

    oscillator.connect(gainNode);
    gainNode.connect(ctx.destination);

    oscillator.start(ctx.currentTime);
    oscillator.stop(ctx.currentTime + duration);
  } catch {
    // Audio not supported or failed, silently ignore
  }
}

export function playSliderChange() {
  playTone(800, 0.05, 'sine', 0.02);
}

export function playButtonClick() {
  playTone(600, 0.1, 'sine', 0.03);
}

export function playPhaseTransition() {
  playTone(400, 0.15, 'sine', 0.04);
  setTimeout(() => playTone(600, 0.15, 'sine', 0.04), 100);
}

export function playScoreReveal(score: number) {
  if (score >= 9) {
    // High score - ascending arpeggio
    playTone(523, 0.15, 'sine', 0.05);
    setTimeout(() => playTone(659, 0.15, 'sine', 0.05), 100);
    setTimeout(() => playTone(784, 0.15, 'sine', 0.05), 200);
    setTimeout(() => playTone(1047, 0.3, 'sine', 0.05), 300);
  } else if (score >= 7) {
    // Good score
    playTone(523, 0.2, 'sine', 0.04);
    setTimeout(() => playTone(784, 0.3, 'sine', 0.04), 150);
  } else if (score >= 5) {
    // Average score
    playTone(440, 0.3, 'sine', 0.04);
  } else {
    // Low score
    playTone(300, 0.3, 'sine', 0.03);
  }
}

export function playPerfectScore() {
  playTone(523, 0.1, 'sine', 0.04);
  setTimeout(() => playTone(659, 0.1, 'sine', 0.04), 80);
  setTimeout(() => playTone(784, 0.1, 'sine', 0.04), 160);
  setTimeout(() => playTone(1047, 0.4, 'sine', 0.05), 240);
}

export function playCountdownTick() {
  playTone(440, 0.05, 'square', 0.02);
}

export function playConnectionSound() {
  playTone(600, 0.1, 'sine', 0.03);
  setTimeout(() => playTone(800, 0.15, 'sine', 0.03), 100);
}
