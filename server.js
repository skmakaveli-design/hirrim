"use strict";

const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const express = require("express");
const { WebSocketServer } = require("ws");

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, "data");
const CREDENTIALS_PATH = path.join(DATA_DIR, "credentials.json");
const FIRST_LOGIN_PATH = path.join(DATA_DIR, "ilk-giris.txt");
const MESSAGES_PATH = path.join(DATA_DIR, "messages.json");
const VOICE_DIR = path.join(DATA_DIR, "voice");
const PHOTO_DIR = path.join(DATA_DIR, "photos");
const JOBS_PATH = path.join(DATA_DIR, "jobs.json");
const MAX_MESSAGE_LENGTH = 2000;
const MAX_JOB_TITLE = 60;
const MAX_JOBS = 200;
const MAX_VOICE_BYTES = 2 * 1024 * 1024;
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const SIGNAL_TYPES = new Set([
  "call-invite",
  "call-accept",
  "call-reject",
  "call-hangup",
  "webrtc-offer",
  "webrtc-answer",
  "webrtc-ice",
]);
const MAX_HISTORY = 5000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 12;

const sessions = new Map();
const loginAttempts = new Map();
const sockets = new Set();
let jobTimer = null;

function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(VOICE_DIR, { recursive: true });
  fs.mkdirSync(PHOTO_DIR, { recursive: true });
}

function atomicWrite(filePath, contents) {
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, contents, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

function hashSecret(secret, salt) {
  const usedSalt = salt || crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(secret, usedSalt, 32).toString("hex");
  return { salt: usedSalt, hash };
}

function secretsMatch(secret, salt, expectedHash) {
  const actual = crypto.scryptSync(secret, salt, 32);
  const expected = Buffer.from(expectedHash, "hex");
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function randomFamilyCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(6);
  return [...bytes].map((byte) => alphabet[byte % alphabet.length]).join("");
}

function randomToken() {
  return crypto.randomBytes(32).toString("hex");
}

function nameKey(value) {
  return String(value || "")
    .trim()
    .toLocaleLowerCase("tr-TR");
}

function cleanDisplayName(value) {
  const name = String(value || "")
    .trim()
    .replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 16) return null;
  if (name.includes("@") || /\d{7,}/.test(name)) return null;
  if (!/^[\p{L}\p{N} _.-]+$/u.test(name)) return null;
  return name;
}

function writeFirstLoginFile(familyCode) {
  const lines = [
    "hirrim — aile kodu",
    "Bu dosya yalnızca bu bilgisayarda durur.",
    "Çocuklardan e-posta, telefon veya kayıt istenmez.",
    "",
    `Aile kodu: ${familyCode}`,
    "",
    "İki kişi bu kodu ve kısa bir görünen ad yazar.",
    "Üçüncü bir görünen ad sohbete giremez.",
    "Kodu değiştirmek için sunucuyu durdurun, data/credentials.json",
    "dosyasını silin ve gerekirse CHAT_FAMILY_CODE ile yeniden başlatın.",
    "Ayrıntı: README.md",
    "",
  ];
  atomicWrite(FIRST_LOGIN_PATH, lines.join("\n"));
}

function persistRoom(room) {
  atomicWrite(
    CREDENTIALS_PATH,
    JSON.stringify(
      {
        familyCodeSalt: room.salt,
        familyCodeHash: room.hash,
        members: room.members,
      },
      null,
      2
    ) + "\n"
  );
}

function loadOrCreateRoom() {
  ensureDataDir();
  const envCode = String(process.env.CHAT_FAMILY_CODE || "").trim();

  if (envCode) {
    if (envCode.length < 4 || envCode.length > 16) {
      throw new Error("CHAT_FAMILY_CODE 4 ile 16 karakter arasında olmalıdır.");
    }
    const hashed = hashSecret(envCode);
    const members =
      fs.existsSync(CREDENTIALS_PATH) &&
      Array.isArray(JSON.parse(fs.readFileSync(CREDENTIALS_PATH, "utf8")).members)
        ? JSON.parse(fs.readFileSync(CREDENTIALS_PATH, "utf8")).members
            .map(cleanDisplayName)
            .filter(Boolean)
            .slice(0, 2)
        : [];
    const room = { salt: hashed.salt, hash: hashed.hash, members };
    persistRoom(room);
    writeFirstLoginFile(envCode);
    return room;
  }

  if (fs.existsSync(CREDENTIALS_PATH)) {
    const parsed = JSON.parse(fs.readFileSync(CREDENTIALS_PATH, "utf8"));
    if (parsed && parsed.familyCodeSalt && parsed.familyCodeHash) {
      const members = Array.isArray(parsed.members)
        ? parsed.members.map(cleanDisplayName).filter(Boolean).slice(0, 2)
        : [];
      return {
        salt: String(parsed.familyCodeSalt),
        hash: String(parsed.familyCodeHash),
        members,
      };
    }
  }

  const familyCode = randomFamilyCode();
  const hashed = hashSecret(familyCode);
  const room = { salt: hashed.salt, hash: hashed.hash, members: [] };
  persistRoom(room);
  writeFirstLoginFile(familyCode);
  return room;
}

function loadMessages() {
  if (!fs.existsSync(MESSAGES_PATH)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(MESSAGES_PATH, "utf8"));
    if (!parsed || !Array.isArray(parsed.messages)) return [];
    return parsed.messages
      .filter(
        (item) =>
          item &&
          typeof item.id === "string" &&
          typeof item.from === "string" &&
          typeof item.ts === "string" &&
          (item.type === "voice"
            ? typeof item.audioId === "string"
            : item.type === "image"
              ? typeof item.photoId === "string"
              : typeof item.text === "string")
      )
      .slice(-MAX_HISTORY);
  } catch {
    return [];
  }
}

function saveMessages(messages) {
  atomicWrite(
    MESSAGES_PATH,
    JSON.stringify({ messages: messages.slice(-MAX_HISTORY) }, null, 2) + "\n"
  );
}

function loadJobs() {
  if (!fs.existsSync(JOBS_PATH)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(JOBS_PATH, "utf8"));
    if (!parsed || !Array.isArray(parsed.jobs)) return [];
    return parsed.jobs
      .filter(
        (item) =>
          item &&
          typeof item.id === "string" &&
          typeof item.title === "string" &&
          typeof item.at === "string" &&
          typeof item.createdBy === "string" &&
          Array.isArray(item.targets)
      )
      .slice(-MAX_JOBS);
  } catch {
    return [];
  }
}

function saveJobs(nextJobs) {
  atomicWrite(
    JOBS_PATH,
    JSON.stringify({ jobs: nextJobs.slice(-MAX_JOBS) }, null, 2) + "\n"
  );
}

const room = loadOrCreateRoom();
let messages = loadMessages();
let jobs = loadJobs();

function findMember(displayName) {
  const key = nameKey(displayName);
  return room.members.find((member) => nameKey(member) === key) || null;
}

function peerOf(displayName) {
  const key = nameKey(displayName);
  return room.members.find((member) => nameKey(member) !== key) || "";
}

function isMember(displayName) {
  return Boolean(findMember(displayName));
}

function clientIp(req) {
  return req.socket.remoteAddress || "unknown";
}

function tooManyLogins(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now - entry.start > LOGIN_WINDOW_MS) {
    loginAttempts.set(ip, { start: now, count: 1 });
    return false;
  }
  entry.count += 1;
  return entry.count > LOGIN_MAX_ATTEMPTS;
}

function createSession(username) {
  const token = randomToken();
  sessions.set(token, {
    username,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  return token;
}

function readSession(token) {
  if (!token || typeof token !== "string") return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt < Date.now()) {
    sessions.delete(token);
    return null;
  }
  if (!isMember(session.username)) return null;
  return session;
}

function authFromRequest(req) {
  const header = req.headers.authorization || "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const queryToken =
    typeof req.query?.token === "string" ? req.query.token.trim() : "";
  return readSession(bearer || queryToken);
}

function publicMessage(message) {
  return {
    id: message.id,
    from: message.from,
    text: message.text || "",
    ts: message.ts,
    type:
      message.type === "voice"
        ? "voice"
        : message.type === "image"
          ? "image"
          : "text",
    audioId: message.audioId || undefined,
    photoId: message.photoId || undefined,
  };
}

function sendToPeer(fromUsername, payload) {
  const raw = JSON.stringify(payload);
  for (const socket of sockets) {
    if (
      socket.readyState === 1 &&
      socket.username &&
      nameKey(socket.username) !== nameKey(fromUsername)
    ) {
      socket.send(raw);
    }
  }
}

function sendToUser(username, payload) {
  const raw = JSON.stringify(payload);
  const key = nameKey(username);
  for (const socket of sockets) {
    if (socket.readyState === 1 && socket.username && nameKey(socket.username) === key) {
      socket.send(raw);
    }
  }
}

function publicJob(job) {
  return {
    id: job.id,
    title: job.title,
    at: job.at,
    createdBy: job.createdBy,
    targets: job.targets,
    who: job.who,
    fired: Boolean(job.fired),
    firedAt: job.firedAt || undefined,
  };
}

function jobsFor(username) {
  const key = nameKey(username);
  return jobs
    .filter(
      (job) =>
        nameKey(job.createdBy) === key ||
        job.targets.some((target) => nameKey(target) === key)
    )
    .map(publicJob);
}

function resolveJobTargets(creator, who) {
  const peer = peerOf(creator);
  if (who === "me") return [findMember(creator)];
  if (who === "peer") {
    if (!peer) return null;
    return [peer];
  }
  if (who === "both") {
    if (!peer) return null;
    return [findMember(creator), peer];
  }
  return null;
}

function fireDueJobs() {
  const now = Date.now();
  let changed = false;
  for (const job of jobs) {
    if (job.fired) continue;
    const due = Date.parse(job.at);
    if (!Number.isFinite(due) || due > now) continue;
    job.fired = true;
    job.firedAt = new Date().toISOString();
    changed = true;
    const alert = {
      type: "job-alert",
      job: publicJob(job),
    };
    for (const target of job.targets) {
      sendToUser(target, alert);
    }
  }
  if (changed) saveJobs(jobs);
}

function startJobTimer() {
  if (jobTimer) return;
  fireDueJobs();
  jobTimer = setInterval(fireDueJobs, 500);
  if (typeof jobTimer.unref === "function") jobTimer.unref();
}

function voicePath(audioId) {
  if (!/^[0-9a-f-]{36}$/i.test(audioId)) return null;
  return path.join(VOICE_DIR, `${audioId}.bin`);
}

function photoPath(photoId) {
  if (!/^[0-9a-f-]{36}$/i.test(photoId)) return null;
  return path.join(PHOTO_DIR, `${photoId}.bin`);
}

function detectImageMime(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return "image/png";
  }
  if (
    buffer.length >= 6 &&
    buffer.slice(0, 3).toString("ascii") === "GIF"
  ) {
    return "image/gif";
  }
  if (
    buffer.length >= 12 &&
    buffer.slice(0, 4).toString("ascii") === "RIFF" &&
    buffer.slice(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return null;
}

function onlineUsernames() {
  const online = new Set();
  for (const socket of sockets) {
    if (socket.readyState === 1 && socket.username) {
      online.add(socket.username);
    }
  }
  return [...online];
}

function sendJson(socket, payload) {
  if (socket.readyState === 1) {
    socket.send(JSON.stringify(payload));
  }
}

function broadcast(payload) {
  const raw = JSON.stringify(payload);
  for (const socket of sockets) {
    if (socket.readyState === 1) socket.send(raw);
  }
}

function broadcastPresence() {
  broadcast({ type: "presence", online: onlineUsernames() });
}

function lanAddresses() {
  const nets = os.networkInterfaces();
  const addresses = [];
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === "IPv4" && !entry.internal) {
        addresses.push(entry.address);
      }
    }
  }
  return addresses;
}

const app = express();
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }
  next();
});
app.use(express.json({ limit: "16kb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, name: "hirrim", title: "ChaMak", users: 2 });
});

app.post("/api/login", (req, res) => {
  const ip = clientIp(req);
  if (tooManyLogins(ip)) {
    res.status(429).json({ error: "Çok fazla deneme. Bir dakika bekleyin." });
    return;
  }

  const displayName = cleanDisplayName(req.body?.name || req.body?.username);
  const familyCode = String(req.body?.familyCode || req.body?.password || "").trim();

  if (!displayName || !familyCode) {
    res.status(400).json({ error: "Kısa bir görünen ad ve aile kodu gerekli." });
    return;
  }

  if (!secretsMatch(familyCode, room.salt, room.hash)) {
    res.status(401).json({ error: "Aile kodu hatalı." });
    return;
  }

  const existing = findMember(displayName);
  if (!existing && room.members.length >= 2) {
    res.status(403).json({
      error: "Bu sohbette yalnızca iki kişi vardır. Üçüncü kişi kabul edilmez.",
    });
    return;
  }

  const username = existing || displayName;
  if (!existing) {
    room.members.push(username);
    persistRoom(room);
  }

  const token = createSession(username);
  res.json({
    token,
    username,
    peer: peerOf(username),
  });
});

app.post("/api/register", (_req, res) => {
  res.status(403).json({
    error: "Kayıt yoktur. Görünen ad ve aile kodu ile girilir.",
  });
});

app.get("/api/me", (req, res) => {
  const session = authFromRequest(req);
  if (!session) {
    res.status(401).json({ error: "Oturum geçersiz." });
    return;
  }
  res.json({
    username: session.username,
    peer: peerOf(session.username),
  });
});

app.get("/api/jobs", (req, res) => {
  const session = authFromRequest(req);
  if (!session) {
    res.status(401).json({ error: "Oturum geçersiz." });
    return;
  }
  res.json({ jobs: jobsFor(session.username) });
});

app.post("/api/jobs", (req, res) => {
  const session = authFromRequest(req);
  if (!session) {
    res.status(401).json({ error: "Oturum geçersiz." });
    return;
  }
  const title = String(req.body?.title || "").trim();
  const who = String(req.body?.who || "me").trim();
  const atRaw = String(req.body?.at || "").trim();
  if (!title) {
    res.status(400).json({ error: "İş adı yazın." });
    return;
  }
  if (title.length > MAX_JOB_TITLE) {
    res.status(400).json({ error: `İş adı en fazla ${MAX_JOB_TITLE} karakter olabilir.` });
    return;
  }
  const due = Date.parse(atRaw);
  if (!Number.isFinite(due)) {
    res.status(400).json({ error: "Tarih ve saat seçin." });
    return;
  }
  if (due < Date.now() - 5000) {
    res.status(400).json({ error: "Geçmiş bir saat seçilemez." });
    return;
  }
  const targets = resolveJobTargets(session.username, who);
  if (!targets) {
    res.status(400).json({
      error: "Karşı taraf henüz girmedi. Önce iki kişi giriş yapsın.",
    });
    return;
  }

  const job = {
    id: crypto.randomUUID(),
    title,
    at: new Date(due).toISOString(),
    createdBy: session.username,
    who,
    targets,
    fired: false,
  };
  jobs.push(job);
  if (jobs.length > MAX_JOBS) jobs = jobs.slice(-MAX_JOBS);
  saveJobs(jobs);
  for (const member of room.members) {
    sendToUser(member, { type: "jobs-updated", jobs: jobsFor(member) });
  }
  res.json({ ok: true, job: publicJob(job) });
});

app.delete("/api/jobs/:id", (req, res) => {
  const session = authFromRequest(req);
  if (!session) {
    res.status(401).json({ error: "Oturum geçersiz." });
    return;
  }
  const id = String(req.params.id || "");
  const job = jobs.find((item) => item.id === id);
  if (!job) {
    res.status(404).json({ error: "İş bulunamadı." });
    return;
  }
  if (nameKey(job.createdBy) !== nameKey(session.username)) {
    res.status(403).json({ error: "Bu işi yalnızca oluşturan silebilir." });
    return;
  }
  jobs = jobs.filter((item) => item.id !== id);
  saveJobs(jobs);
  for (const member of room.members) {
    sendToUser(member, { type: "jobs-updated", jobs: jobsFor(member) });
  }
  res.json({ ok: true });
});

app.get("/api/messages", (req, res) => {
  const session = authFromRequest(req);
  if (!session) {
    res.status(401).json({ error: "Oturum geçersiz." });
    return;
  }
  res.json({ messages: messages.map(publicMessage) });
});

app.post(
  "/api/voice",
  express.raw({ type: "*/*", limit: MAX_VOICE_BYTES }),
  (req, res) => {
    const session = authFromRequest(req);
    if (!session) {
      res.status(401).json({ error: "Oturum geçersiz." });
      return;
    }
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!body.length) {
      res.status(400).json({ error: "Ses kaydı boş." });
      return;
    }
    if (body.length > MAX_VOICE_BYTES) {
      res.status(413).json({ error: "Ses kaydı çok uzun." });
      return;
    }

    const audioId = crypto.randomUUID();
    fs.writeFileSync(voicePath(audioId), body);
    const message = {
      id: crypto.randomUUID(),
      from: session.username,
      type: "voice",
      audioId,
      text: "",
      mime: String(req.headers["content-type"] || "audio/webm"),
      ts: new Date().toISOString(),
    };
    messages.push(message);
    if (messages.length > MAX_HISTORY) {
      messages = messages.slice(-MAX_HISTORY);
    }
    saveMessages(messages);
    broadcast({ type: "message", message: publicMessage(message) });
    res.json({ ok: true, message: publicMessage(message) });
  }
);

app.post(
  "/api/photo",
  express.raw({ type: "*/*", limit: MAX_PHOTO_BYTES }),
  (req, res) => {
    const session = authFromRequest(req);
    if (!session) {
      res.status(401).json({ error: "Oturum geçersiz." });
      return;
    }
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!body.length) {
      res.status(400).json({ error: "Fotoğraf boş." });
      return;
    }
    if (body.length > MAX_PHOTO_BYTES) {
      res.status(413).json({ error: "Fotoğraf en fazla 2 MB olabilir." });
      return;
    }
    const mime = detectImageMime(body);
    if (!mime) {
      res.status(400).json({ error: "Yalnızca JPEG, PNG, GIF veya WEBP gönderilebilir." });
      return;
    }

    const photoId = crypto.randomUUID();
    fs.writeFileSync(photoPath(photoId), body);
    const message = {
      id: crypto.randomUUID(),
      from: session.username,
      type: "image",
      photoId,
      text: "",
      mime,
      ts: new Date().toISOString(),
    };
    messages.push(message);
    if (messages.length > MAX_HISTORY) {
      messages = messages.slice(-MAX_HISTORY);
    }
    saveMessages(messages);
    broadcast({ type: "message", message: publicMessage(message) });
    res.json({ ok: true, message: publicMessage(message) });
  }
);

app.get("/api/photo/:id", (req, res) => {
  const session = authFromRequest(req);
  if (!session) {
    res.status(401).json({ error: "Oturum geçersiz." });
    return;
  }
  const filePath = photoPath(String(req.params.id || ""));
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ error: "Fotoğraf bulunamadı." });
    return;
  }
  const stored = messages.find((item) => item.photoId === req.params.id);
  res.setHeader("Content-Type", stored?.mime || "image/jpeg");
  res.setHeader("Cache-Control", "private, max-age=3600");
  fs.createReadStream(filePath).pipe(res);
});

app.get("/api/voice/:id", (req, res) => {
  const session = authFromRequest(req);
  if (!session) {
    res.status(401).json({ error: "Oturum geçersiz." });
    return;
  }
  const filePath = voicePath(String(req.params.id || ""));
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ error: "Ses kaydı bulunamadı." });
    return;
  }
  const stored = messages.find((item) => item.audioId === req.params.id);
  res.setHeader("Content-Type", stored?.mime || "audio/webm");
  res.setHeader("Cache-Control", "private, max-age=3600");
  fs.createReadStream(filePath).pipe(res);
});

app.post("/api/logout", (req, res) => {
  const header = req.headers.authorization || "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (bearer) sessions.delete(bearer);
  res.json({ ok: true });
});

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (url.pathname !== "/ws") {
    socket.destroy();
    return;
  }

  const token = url.searchParams.get("token") || "";
  const session = readSession(token);
  if (!session) {
    socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.username = session.username;
    ws.token = token;
    wss.emit("connection", ws, req);
  });
});

wss.on("connection", (ws) => {
  sockets.add(ws);
  sendJson(ws, {
    type: "hello",
    username: ws.username,
    peer: peerOf(ws.username),
    messages: messages.map(publicMessage),
    jobs: jobsFor(ws.username),
    online: onlineUsernames(),
  });
  broadcastPresence();

  ws.on("message", (raw) => {
    const session = readSession(ws.token);
    if (!session || session.username !== ws.username) {
      sendJson(ws, { type: "error", error: "Oturum geçersiz." });
      ws.close();
      return;
    }

    let payload;
    try {
      payload = JSON.parse(String(raw));
    } catch {
      sendJson(ws, { type: "error", error: "Geçersiz ileti." });
      return;
    }

    if (payload && SIGNAL_TYPES.has(payload.type)) {
      sendToPeer(ws.username, {
        type: payload.type,
        from: ws.username,
        sdp: payload.sdp,
        candidate: payload.candidate,
      });
      return;
    }

    if (!payload || payload.type !== "message") {
      sendJson(ws, { type: "error", error: "Bilinmeyen ileti türü." });
      return;
    }

    const text = String(payload.text || "").trim();
    if (!text) {
      sendJson(ws, { type: "error", error: "Boş mesaj gönderilemez." });
      return;
    }
    if (text.length > MAX_MESSAGE_LENGTH) {
      sendJson(ws, {
        type: "error",
        error: `Mesaj en fazla ${MAX_MESSAGE_LENGTH} karakter olabilir.`,
      });
      return;
    }

    const message = {
      id: crypto.randomUUID(),
      from: ws.username,
      type: "text",
      text,
      ts: new Date().toISOString(),
    };
    messages.push(message);
    if (messages.length > MAX_HISTORY) {
      messages = messages.slice(-MAX_HISTORY);
    }
    saveMessages(messages);
    broadcast({ type: "message", message: publicMessage(message) });
  });

  ws.on("close", () => {
    sockets.delete(ws);
    broadcastPresence();
  });

  ws.on("error", () => {
    sockets.delete(ws);
  });
});

app.use((err, req, res, next) => {
  if (err && (err.type === "entity.too.large" || err.status === 413 || err.statusCode === 413)) {
    const photo = String(req.path || "").includes("/photo");
    res.status(413).json({
      error: photo
        ? "Fotoğraf en fazla 2 MB olabilir."
        : "Ses kaydı çok uzun.",
    });
    return;
  }
  next(err);
});

server.listen(PORT, HOST, () => {
  const addresses = lanAddresses();
  console.log("hirrim sunucusu çalışıyor.");
  console.log(`Yerel adres: http://127.0.0.1:${PORT}`);
  for (const address of addresses) {
    console.log(`Ağ adresi:   http://${address}:${PORT}`);
  }
  if (fs.existsSync(FIRST_LOGIN_PATH)) {
    console.log(`Giriş bilgileri: ${FIRST_LOGIN_PATH}`);
  } else {
    console.log("Giriş bilgileri ortam değişkenlerinden alındı.");
  }
  console.log("Durdurmak için Ctrl+C.");
  startJobTimer();
});

function shutdown() {
  if (jobTimer) clearInterval(jobTimer);
  for (const socket of sockets) {
    try {
      socket.close();
    } catch {
      // ignore
    }
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
