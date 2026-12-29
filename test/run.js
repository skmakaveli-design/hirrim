"use strict";

const { spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { WebSocket } = require("ws");

const ROOT = path.join(__dirname, "..");
const PORT = 34567;
const BASE = `http://127.0.0.1:${PORT}`;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function waitForHealth(timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(`${BASE}/api/health`);
      if (response.ok) {
        const body = await response.json();
        if (body.name !== "hirrim") throw new Error("Sağlık yanıtında hirrim adı yok");
        return;
      }
    } catch {
      // retry
    }
    await sleep(100);
  }
  throw new Error("Sunucu ayağa kalkmadı.");
}

function startServer(dataDir) {
  const child = spawn(process.execPath, ["server.js"], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: "127.0.0.1",
      DATA_DIR: dataDir,
      CHAT_FAMILY_CODE: "AILE42",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += chunk.toString();
  });
  child.stderr.on("data", (chunk) => {
    output += chunk.toString();
  });
  child.getOutput = () => output;
  return child;
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  child.kill("SIGTERM");
  const start = Date.now();
  while (child.exitCode === null && Date.now() - start < 3000) {
    await sleep(50);
  }
  if (child.exitCode === null) child.kill("SIGKILL");
}

async function login(username, password) {
  const response = await fetch(`${BASE}/api/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: username, familyCode: password }),
  });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, body };
}

function connectClient(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${encodeURIComponent(token)}`);
    const messages = [];
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error("WebSocket zaman aşımı"));
    }, 5000);

    ws.on("message", (raw) => {
      messages.push(JSON.parse(String(raw)));
    });

    ws.on("open", () => {
      clearTimeout(timer);
      resolve({
        ws,
        messages,
        waitFor(predicate, timeoutMs = 4000) {
          return new Promise((res, rej) => {
            const started = Date.now();
            const tick = () => {
              const found = messages.find(predicate);
              if (found) {
                res(found);
                return;
              }
              if (Date.now() - started > timeoutMs) {
                rej(new Error("Beklenen WebSocket iletisi gelmedi"));
                return;
              }
              setTimeout(tick, 30);
            };
            tick();
          });
        },
      });
    });

    ws.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

async function expectWsRejected(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(
      `ws://127.0.0.1:${PORT}/ws?token=${encodeURIComponent(token)}`
    );
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error("Geçersiz WebSocket bağlantısı reddedilmedi"));
    }, 4000);
    ws.on("open", () => {
      clearTimeout(timer);
      ws.close();
      reject(new Error("Geçersiz jetonla WebSocket açıldı"));
    });
    ws.on("unexpected-response", (_req, res) => {
      clearTimeout(timer);
      resolve(res.statusCode);
    });
    ws.on("error", () => {
      clearTimeout(timer);
      resolve(0);
    });
  });
}

async function main() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sohbet-test-"));
  let server = startServer(dataDir);

  try {
    await waitForHealth();

    const badPass = await login("ayse", "yanlis");
    assert(badPass.status === 401, "Yanlış aile kodu 401 olmalı");

    const user1 = await login("ayse", "AILE42");
    const user2 = await login("mehmet", "AILE42");
    assert(user1.status === 200 && user1.body.token, "Birinci kullanıcı giriş yapamadı");
    assert(user2.status === 200 && user2.body.token, "İkinci kullanıcı giriş yapamadı");

    const third = await login("ucuncu", "AILE42");
    assert(third.status === 403, `Üçüncü kullanıcı 403 beklenirdi, gelen: ${third.status}`);
    assert(
      String(third.body.error || "").includes("iki kişi"),
      "Üçüncü kullanıcı için Türkçe red mesajı yok"
    );

    const register = await fetch(`${BASE}/api/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "ucuncu", familyCode: "AILE42" }),
    });
    assert(register.status === 403, "Kayıt uç noktası kapalı olmalı");

    const rejected = await expectWsRejected("sahte-jeton");
    assert(rejected === 401 || rejected === 0, "Sahte jetonlu WebSocket reddedilmeli");

    const client1 = await connectClient(user1.body.token);
    const client2 = await connectClient(user2.body.token);
    await client1.waitFor((item) => item.type === "hello");
    await client2.waitFor((item) => item.type === "hello");

    client1.ws.send(JSON.stringify({ type: "message", text: "Merhaba Mehmet" }));
    const from1 = await client2.waitFor(
      (item) => item.type === "message" && item.message?.text === "Merhaba Mehmet"
    );
    assert(from1.message.from === "ayse", "İlk mesajın göndereni ayse olmalı");
    assert(from1.message.ts, "Mesajda zaman damgası olmalı");

    client2.ws.send(JSON.stringify({ type: "message", text: "Merhaba Ayşe" }));
    const from2 = await client1.waitFor(
      (item) => item.type === "message" && item.message?.text === "Merhaba Ayşe"
    );
    assert(from2.message.from === "mehmet", "İkinci mesajın göndereni mehmet olmalı");

    const voiceBytes = Buffer.from("RIFF-hirrim-voice-test");
    const voiceUpload = await fetch(`${BASE}/api/voice`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${user1.body.token}`,
        "Content-Type": "audio/webm",
      },
      body: voiceBytes,
    });
    const voicePayload = await voiceUpload.json();
    assert(voiceUpload.status === 200 && voicePayload.message?.audioId, "Ses yüklenemedi");
    const voiceEvent = await client2.waitFor(
      (item) => item.type === "message" && item.message?.type === "voice"
    );
    assert(voiceEvent.message.from === "ayse", "Sesli mesaj ayse'den gelmeli");

    const voiceGet = await fetch(`${BASE}/api/voice/${voicePayload.message.audioId}`, {
      headers: { Authorization: `Bearer ${user2.body.token}` },
    });
    const downloaded = Buffer.from(await voiceGet.arrayBuffer());
    assert(voiceGet.ok && downloaded.equals(voiceBytes), "Karşı taraf ses kaydını alamadı");

    const voiceDenied = await fetch(`${BASE}/api/voice/${voicePayload.message.audioId}`);
    assert(voiceDenied.status === 401, "Oturumsuz ses indirme reddedilmeli");

    const photoBytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64"
    );
    const photoUpload = await fetch(`${BASE}/api/photo`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${user1.body.token}`,
        "Content-Type": "image/png",
      },
      body: photoBytes,
    });
    const photoPayload = await photoUpload.json();
    assert(photoUpload.status === 200 && photoPayload.message?.photoId, "Fotoğraf yüklenemedi");
    assert(photoPayload.message.type === "image", "Fotoğraf mesaj türü image olmalı");
    const photoEvent = await client2.waitFor(
      (item) => item.type === "message" && item.message?.type === "image"
    );
    assert(photoEvent.message.from === "ayse", "Fotoğraf ayse'den gelmeli");

    const photoGet = await fetch(`${BASE}/api/photo/${photoPayload.message.photoId}`, {
      headers: { Authorization: `Bearer ${user2.body.token}` },
    });
    const photoDownloaded = Buffer.from(await photoGet.arrayBuffer());
    assert(photoGet.ok && photoDownloaded.equals(photoBytes), "Karşı taraf fotoğrafı alamadı");
    assert(
      String(photoGet.headers.get("content-type") || "").includes("image/png"),
      "Fotoğraf PNG olarak dönmeli"
    );

    const photoDenied = await fetch(`${BASE}/api/photo/${photoPayload.message.photoId}`);
    assert(photoDenied.status === 401, "Oturumsuz fotoğraf indirme reddedilmeli");

    const badPhoto = await fetch(`${BASE}/api/photo`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${user1.body.token}`,
        "Content-Type": "image/png",
      },
      body: Buffer.from("not-an-image"),
    });
    assert(badPhoto.status === 400, "Geçersiz dosya fotoğraf olarak kabul edilmemeli");

    const hugePhoto = Buffer.alloc(2 * 1024 * 1024 + 8, 0);
    hugePhoto[0] = 0xff;
    hugePhoto[1] = 0xd8;
    hugePhoto[2] = 0xff;
    const hugeUpload = await fetch(`${BASE}/api/photo`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${user1.body.token}`,
        "Content-Type": "image/jpeg",
      },
      body: hugePhoto,
    });
    assert(hugeUpload.status === 413, "2 MB üstü fotoğraf reddedilmeli");

    const jobAt = new Date(Date.now() + 1600).toISOString();
    const jobCreate = await fetch(`${BASE}/api/jobs`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${user1.body.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ title: "Ödev", at: jobAt, who: "peer" }),
    });
    const jobPayload = await jobCreate.json();
    assert(jobCreate.status === 200 && jobPayload.job?.id, "İş kaydedilemedi");
    const jobsListed = await fetch(`${BASE}/api/jobs`, {
      headers: { Authorization: `Bearer ${user2.body.token}` },
    });
    const jobsBody = await jobsListed.json();
    assert(
      (jobsBody.jobs || []).some((item) => item.id === jobPayload.job.id && item.title === "Ödev"),
      "Karşı taraf işi göremedi"
    );
    const jobAlert = await client2.waitFor(
      (item) => item.type === "job-alert" && item.job?.id === jobPayload.job.id,
      5000
    );
    assert(jobAlert.job.title === "Ödev", "İş uyarısı karşı tarafa gitmedi");
    const storedJobs = JSON.parse(fs.readFileSync(path.join(dataDir, "jobs.json"), "utf8"));
    assert(
      (storedJobs.jobs || []).some((item) => item.id === jobPayload.job.id && item.fired),
      "İş sunucuda ateşlenmiş olarak durmalı"
    );

    client1.ws.send(JSON.stringify({ type: "call-invite" }));
    const invite = await client2.waitFor((item) => item.type === "call-invite");
    assert(invite.from === "ayse", "Arama daveti ayse'den gelmeli");
    client2.ws.send(JSON.stringify({ type: "call-accept" }));
    await client1.waitFor((item) => item.type === "call-accept");
    client1.ws.send(JSON.stringify({ type: "webrtc-offer", sdp: { type: "offer", sdp: "v=0" } }));
    const offer = await client2.waitFor((item) => item.type === "webrtc-offer");
    assert(offer.sdp?.type === "offer", "WebRTC teklifi iletilmedi");
    client2.ws.send(JSON.stringify({ type: "webrtc-answer", sdp: { type: "answer", sdp: "v=0" } }));
    await client1.waitFor((item) => item.type === "webrtc-answer");
    client1.ws.send(JSON.stringify({ type: "webrtc-ice", candidate: { candidate: "candidate:1" } }));
    await client2.waitFor((item) => item.type === "webrtc-ice");
    client2.ws.send(JSON.stringify({ type: "call-hangup" }));
    await client1.waitFor((item) => item.type === "call-hangup");

    client1.ws.close();
    client2.ws.close();
    await stopServer(server);

    const stored = JSON.parse(
      fs.readFileSync(path.join(dataDir, "messages.json"), "utf8")
    );
    assert(stored.messages.length === 4, "Metin, ses ve fotoğraf diske yazılmalı");
    assert(
      fs.existsSync(path.join(dataDir, "voice", `${voicePayload.message.audioId}.bin`)),
      "Ses dosyası sunucuda durmalı"
    );
    assert(
      fs.existsSync(path.join(dataDir, "photos", `${photoPayload.message.photoId}.bin`)),
      "Fotoğraf dosyası sunucuda durmalı"
    );

    server = startServer(dataDir);
    await waitForHealth();

    const again1 = await login("ayse", "AILE42");
    const again2 = await login("mehmet", "AILE42");
    assert(again1.status === 200 && again2.status === 200, "Yeniden başlatınca giriş başarısız");

    const historyResponse = await fetch(`${BASE}/api/messages`, {
      headers: { Authorization: `Bearer ${again1.body.token}` },
    });
    const history = await historyResponse.json();
    const texts = (history.messages || []).map((item) => item.text);
    assert(texts.includes("Merhaba Mehmet"), "Yeniden başlatınca ilk mesaj durmalı");
    assert(texts.includes("Merhaba Ayşe"), "Yeniden başlatınca ikinci mesaj durmalı");

    const client1b = await connectClient(again1.body.token);
    const hello = await client1b.waitFor((item) => item.type === "hello");
    const helloTexts = (hello.messages || []).map((item) => item.text);
    assert(helloTexts.includes("Merhaba Mehmet"), "WebSocket geçmişi ilk mesajı içermeli");
    assert(helloTexts.includes("Merhaba Ayşe"), "WebSocket geçmişi ikinci mesajı içermeli");
    assert(
      (hello.messages || []).some((item) => item.type === "voice"),
      "Yeniden başlatınca sesli mesaj durmalı"
    );
    assert(
      (hello.messages || []).some((item) => item.type === "image" && item.photoId),
      "Yeniden başlatınca fotoğraf durmalı"
    );
    client1b.ws.close();

    const thirdAgain = await login("ucuncu", "AILE42");
    assert(thirdAgain.status === 403, "Yeniden başlatınca da üçüncü kullanıcı reddedilmeli");

    console.log("Tüm testler geçti.");
  } catch (error) {
    console.error("Test başarısız:", error.message);
    if (server) console.error(server.getOutput());
    process.exitCode = 1;
  } finally {
    await stopServer(server);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

main();
