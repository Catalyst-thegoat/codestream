const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { v4: uuidv4 } = require('uuid');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

const PORT = process.env.PORT || 3012;

// Store rooms and users
const rooms = new Map();
const users = new Map();

// Code templates
const CODE_TEMPLATES = {
  javascript: `// JavaScript Code
function fibonacci(n) {
  if (n <= 1) return n;
  return fibonacci(n - 1) + fibonacci(n - 2);
}

// Test
console.log(fibonacci(10));`,

  python: `# Python Code
def fibonacci(n):
    if n <= 1:
        return n
    return fibonacci(n - 1) + fibonacci(n - 2)

# Test
print(fibonacci(10))`,

  html: `<!-- HTML Template -->
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>My Page</title>
</head>
<body>
  <h1>Hello World!</h1>
</body>
</html>`,

  css: `/* CSS Styles */
body {
  font-family: 'Arial', sans-serif;
  margin: 0;
  padding: 20px;
  background: #f5f5f5;
}

h1 {
  color: #333;
  text-align: center;
}`
};

// Language configurations
const LANGUAGES = {
  javascript: { name: 'JavaScript', icon: '🟨', template: CODE_TEMPLATES.javascript },
  python: { name: 'Python', icon: '🐍', template: CODE_TEMPLATES.python },
  html: { name: 'HTML', icon: '🌐', template: CODE_TEMPLATES.html },
  css: { name: 'CSS', icon: '🎨', template: CODE_TEMPLATES.css }
};

// Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// API Routes
app.get('/api/languages', (req, res) => {
  const langs = Object.entries(LANGUAGES).map(([key, value]) => ({
    id: key,
    name: value.name,
    icon: value.icon
  }));
  res.json({ success: true, data: langs });
});

app.get('/api/templates', (req, res) => {
  res.json({ success: true, data: CODE_TEMPLATES });
});

// Socket.IO Events
io.on('connection', (socket) => {
  console.log(`User connected: ${socket.id}`);

  // Create room
  socket.on('create-room', ({ roomName, language }) => {
    const roomId = roomName || uuidv4().slice(0, 8);
    const room = {
      id: roomId,
      language: language || 'javascript',
      code: CODE_TEMPLATES[language] || CODE_TEMPLATES.javascript,
      users: [],
      createdAt: new Date()
    };
    rooms.set(roomId, room);
    socket.join(roomId);
    
    users.set(socket.id, { roomId, username: `User-${socket.id.slice(0, 4)}` });
    room.users.push({ id: socket.id, username: `User-${socket.id.slice(0, 4)}` });
    
    socket.emit('room-created', { roomId, room });
    console.log(`Room created: ${roomId}`);
  });

  // Join room
  socket.on('join-room', ({ roomId, username }) => {
    const room = rooms.get(roomId);
    
    if (!room) {
      socket.emit('error', { message: 'Room not found' });
      return;
    }

    const userName = username || `User-${socket.id.slice(0, 4)}`;
    socket.join(roomId);
    
    users.set(socket.id, { roomId, username: userName });
    room.users.push({ id: socket.id, username: userName });
    
    // Notify others
    socket.to(roomId).emit('user-joined', { 
      user: { id: socket.id, username: userName },
      users: room.users
    });

    // Send current state to new user
    socket.emit('room-joined', { 
      roomId,
      room,
      users: room.users
    });
    
    console.log(`${userName} joined room: ${roomId}`);
  });

  // Code change
  socket.on('code-change', ({ roomId, code, cursorPosition }) => {
    const room = rooms.get(roomId);
    if (room) {
      room.code = code;
      socket.to(roomId).emit('code-updated', { 
        code, 
        userId: socket.id,
        cursorPosition 
      });
    }
  });

  // Cursor position
  socket.on('cursor-move', ({ roomId, position, selection }) => {
    const user = users.get(socket.id);
    if (user) {
      socket.to(roomId).emit('cursor-updated', {
        userId: socket.id,
        username: user.username,
        position,
        selection
      });
    }
  });

  // Language change
  socket.on('language-change', ({ roomId, language }) => {
    const room = rooms.get(roomId);
    if (room) {
      room.language = language;
      if (CODE_TEMPLATES[language]) {
        room.code = CODE_TEMPLATES[language];
      }
      io.to(roomId).emit('language-updated', { 
        language,
        code: room.code
      });
    }
  });

  // Chat message
  socket.on('chat-message', ({ roomId, message }) => {
    const user = users.get(socket.id);
    if (user) {
      io.to(roomId).emit('new-message', {
        userId: socket.id,
        username: user.username,
        message,
        timestamp: new Date()
      });
    }
  });

  // Disconnect
  socket.on('disconnect', () => {
    const user = users.get(socket.id);
    if (user) {
      const room = rooms.get(user.roomId);
      if (room) {
        room.users = room.users.filter(u => u.id !== socket.id);
        socket.to(user.roomId).emit('user-left', {
          userId: socket.id,
          username: user.username,
          users: room.users
        });

        // Delete empty rooms
        if (room.users.length === 0) {
          rooms.delete(user.roomId);
          console.log(`Room deleted: ${user.roomId}`);
        }
      }
      users.delete(socket.id);
    }
    console.log(`User disconnected: ${socket.id}`);
  });
});

// Health check
app.get('/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    rooms: rooms.size,
    users: users.size,
    uptime: process.uptime()
  });
});

// Serve frontend
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

server.listen(PORT, () => {
  console.log(`🚀 CodeStream server running on port ${PORT}`);
  console.log(`💻 Real-time code collaboration platform`);
});
