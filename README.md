# Multi-Display Video Sync System (BrandContext Dual-App Challenge)

A real-time multi-display video synchronization system built with **Node.js**, **Express**, and **Socket.IO**. A central **Controller** orchestrates playback state across multiple browser **Display** clients using server-authoritative anchor timing, NTP-lite clock offset estimation, smooth playback-rate nudging, and thresholded hard-seeks.

## Live Deployment

- **Hosted App (Render):** `https://brandcontext-video-sync-qtdw.onrender.com`
- **Controller:** `https://brandcontext-video-sync-qtdw.onrender.com/controller`
- **Display 1:** `https://brandcontext-video-sync-qtdw.onrender.com/display?id=display-1`
- **Display 2:** `https://brandcontext-video-sync-qtdw.onrender.com/display?id=display-2`

> **Note:** On Render's free tier, the service may spin down when idle; allow ~30–50 seconds for the first request to wake up.

## Architecture Overview

- **Backend & State Orchestrator (`server.js`):**
  - Serves static assets from `public/` and routes `/controller` and `/display`.
  - Maintains an authoritative session state (`version`, `videoId`, `videoUrl`, `status`, `anchorPosition`, `anchorTimestamp`).
  - Computes expected playback position from the authoritative anchor rather than relying on client timers alone.
  - Broadcasts state updates and aggregates display telemetry snapshots (drift, correction mode, RTT, connection status) for controllers.
- **Controller App (`public/controller.html`):**
  - Lets an operator select from predefined videos in `public/videos/`, trigger **Play**, **Pause**, **Restart**, and **Seek** (numeric seconds or timeline slider), and launch display tabs (`/display?id=display-1`, `/display?id=display-2`).
  - Displays session version, status, live expected position, estimated clock offset, and a per-display telemetry table.
- **Display Client (`public/display.html`):**
  - Connects with a `displayId` query parameter (e.g., `?id=display-1`), estimates clock offset against the server (`time:ping` / `time:pong`), and renders a diagnostic HUD (`CLIENT ID`, `CONNECTION`, `PLAYER STATE`, `LOCAL POSITION`, `EXPECTED POSITION`, `DRIFT / CORRECTION`).
  - Handles browser autoplay and unmuted audio restrictions with a one-click **Enable Playback** unlock flow.

## Synchronization & Drift Correction Model

1. **Server-Authoritative Anchor Timing:**
   - When paused, expected position equals `anchorPosition`.
   - When playing, expected position equals `anchorPosition + max(0, (serverNow - anchorTimestamp) / 1000)`.
2. **NTP-Lite Clock Offset:**
   - Clients periodically send `time:ping` with `clientSentTime`; the server replies with `time:pong` containing `serverTime`.
   - Offset is estimated via `serverTime - (clientSentTime + rtt / 2)` so client-side expected position and drift calculations align with the server clock.
3. **Drift Thresholds & Correction Modes:**
   - **Deadband (`<= 40 ms`):** `in-sync` — keeps `playbackRate = 1.0`.
   - **Moderate Drift (`40 ms` to `350 ms`):** `rate-1.05x` when behind expected position (`driftMs < 0`) or `rate-0.95x` when ahead (`driftMs > 0`) to converge smoothly without jarring jumps.
   - **Large Drift (`> 350 ms`):** `hard-seek` — snaps `video.currentTime` to expected position with a cooldown (`2000 ms`) to prevent seek loops during buffering.

## Project Structure

```text
brandcontext-video-sync/
├── public/
│   ├── videos/
│   │   ├── qable-sample-360p-10s.mp4
│   │   └── sample-5s-360p.webm
│   ├── controller.html
│   └── display.html
├── Screenshots/
├── .env.example
├── .gitignore
├── package.json
├── package-lock.json
├── README.md
└── server.js
```

## Setup & Local Run Instructions

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure environment (optional):**
   Create a `.env` file if needed (e.g., `PORT=3000`). The app defaults to port `3000`.
3. **Start the server:**
   ```bash
   npm start
   ```
4. **Open the apps locally:**
   - Controller: `http://localhost:3000/controller`
   - Display 1: `http://localhost:3000/display?id=display-1`
   - Display 2: `http://localhost:3000/display?id=display-2`

## Verification & Edge Cases Handled

- **Multi-display Play / Pause / Seek / Restart / Video Switch:** Verified state version increments and synchronized updates across multiple display tabs.
- **Autoplay & Audio Unlock:** Browsers may block autoplay or unmuted playback until user interaction; displays show an **Enable Playback** prompt when interaction is required.
- **End-of-Clip vs. Active Session Clock:** Short test clips stop advancing `currentTime` at their natural duration even if the session remains in `PLAYING` state until paused or restarted.