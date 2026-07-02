# Chroma Memory

A perceptual color memory game. You're shown a target color, then asked to
recreate it from memory using hue/saturation/brightness sliders. Your guess is
scored against the target using CIEDE2000 — a color-difference formula tuned
to match human visual perception, not raw RGB distance.

Play solo, or start a multiplayer lobby and compete with friends in real time
over WebSockets.

## Features

- Single-player rounds with a memorize/guess/result flow
- Real-time multiplayer lobbies (Socket.IO)
- CIEDE2000-based perceptual color scoring
- Color-blind friendly patterns/descriptions as an accessibility aid
- Sound feedback and score-reveal animations

## Run locally

**Prerequisites:** Node.js

1. Install dependencies:
   ```
   npm install
   ```
2. Start the multiplayer WebSocket server:
   ```
   npm run dev:ws
   ```
3. In a separate terminal, start the app:
   ```
   npm run dev
   ```
4. Open http://localhost:3000

## Scripts

- `npm run dev` — start the Vite dev server
- `npm run dev:ws` — start the multiplayer WebSocket server
- `npm run build` — production build
- `npm run preview` — preview a production build
- `npm run lint` — type-check with `tsc`
