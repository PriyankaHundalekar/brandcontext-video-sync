require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

app.use(express.static(path.join(__dirname, 'public')));

// Routes for Controller and Display apps
app.get('/', (req, res) => res.redirect('/controller'));
app.get('/controller', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'controller.html'));
});
app.get('/display', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'display.html'));
});


const VIDEOS = [
  {
    id: 'qable-mp4-10s',
    title: 'QAble Sample 360p MP4 (10s)',
    url: '/videos/qable-sample-360p-10s.mp4'
  }
];

// Authoritative playback session state
let sessionState = {
  version: 1,
  videoId: VIDEOS[0].id,
  videoUrl: VIDEOS[0].url,
  status: 'paused', // 'playing' | 'paused'
  anchorPosition: 0, // seconds at anchorTimestamp
  anchorTimestamp: Date.now() // server epoch ms when anchor was recorded
};

// Connected display clients: displayId -> latest telemetry
const displays = new Map();

function getExpectedPosition(now = Date.now()) {
  if (sessionState.status === 'paused') {
    return sessionState.anchorPosition;
  }
  const elapsedSec = Math.max(0, (now - sessionState.anchorTimestamp) / 1000);
  return sessionState.anchorPosition + elapsedSec;
}

function broadcastState() {
  io.emit('state:update', {
    ...sessionState,
    serverNow: Date.now(),
    expectedPosition: getExpectedPosition()
  });
}

function broadcastDisplays() {
  io.to('controllers').emit('displays:update', Array.from(displays.values()));
}

io.on('connection', (socket) => {
  const { role, displayId } = socket.handshake.query;

  // Clock offset probe (NTP-lite)
  socket.on('time:ping', (clientSentTime) => {
    socket.emit('time:pong', {
      clientSentTime,
      serverTime: Date.now()
    });
  });

  if (role === 'controller') {
    socket.join('controllers');
    socket.emit('videos:list', VIDEOS);
    socket.emit('state:update', {
      ...sessionState,
      serverNow: Date.now(),
      expectedPosition: getExpectedPosition()
    });
    broadcastDisplays();

    socket.on('command:select_video', (videoId) => {
      const video = VIDEOS.find((v) => v.id === videoId);
      if (!video) return;
      sessionState = {
        version: sessionState.version + 1,
        videoId: video.id,
        videoUrl: video.url,
        status: 'paused',
        anchorPosition: 0,
        anchorTimestamp: Date.now()
      };
      broadcastState();
    });

    socket.on('command:play', () => {
      if (sessionState.status === 'playing') return;
      sessionState = {
        ...sessionState,
        version: sessionState.version + 1,
        status: 'playing',
        anchorTimestamp: Date.now()
      };
      broadcastState();
    });

    socket.on('command:pause', () => {
      if (sessionState.status === 'paused') return;
      const now = Date.now();
      sessionState = {
        ...sessionState,
        version: sessionState.version + 1,
        anchorPosition: getExpectedPosition(now),
        status: 'paused',
        anchorTimestamp: now
      };
      broadcastState();
    });

    socket.on('command:seek', (targetSec) => {
      const pos = Math.max(0, Number(targetSec) || 0);
      sessionState = {
        ...sessionState,
        version: sessionState.version + 1,
        anchorPosition: pos,
        anchorTimestamp: Date.now()
      };
      broadcastState();
    });

    socket.on('command:restart', () => {
      sessionState = {
        ...sessionState,
        version: sessionState.version + 1,
        anchorPosition: 0,
        anchorTimestamp: Date.now()
      };
      broadcastState();
    });
  }

  if (role === 'display') {
    const id = displayId || `display-${socket.id.slice(0, 5)}`;
    socket.join('displays');

    displays.set(id, {
      displayId: id,
      socketId: socket.id,
      connected: true,
      playbackState: 'loading',
      currentTime: 0,
      driftMs: 0,
      correctionMode: 'none',
      rttMs: 0,
      lastSeen: Date.now()
    });

    socket.emit('state:update', {
      ...sessionState,
      serverNow: Date.now(),
      expectedPosition: getExpectedPosition()
    });
    broadcastDisplays();

    socket.on('display:telemetry', (data) => {
      const now = Date.now();
      const expected = getExpectedPosition(now);
      const driftMs = Math.round((data.currentTime - expected) * 1000);

      displays.set(id, {
        displayId: id,
        socketId: socket.id,
        connected: true,
        playbackState: data.playbackState,
        currentTime: data.currentTime,
        expectedPosition: expected,
        driftMs,
        correctionMode: data.correctionMode || 'none',
        rttMs: data.rttMs || 0,
        lastSeen: now
      });
    });

    socket.on('disconnect', () => {
      const existing = displays.get(id);
      if (existing) {
        displays.set(id, {
          ...existing,
          connected: false,
          playbackState: 'disconnected',
          lastSeen: Date.now()
        });
        broadcastDisplays();
      }
    });
  }
});

// Push display telemetry snapshots to controllers at 4Hz
setInterval(() => {
  broadcastDisplays();
}, 250);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log(`Controller: http://localhost:${PORT}/controller`);
  console.log(`Display 1:  http://localhost:${PORT}/display?id=display-1`);
  console.log(`Display 2:  http://localhost:${PORT}/display?id=display-2`);
});