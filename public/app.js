(() => {
  const SUBTITLES = ["Kartal", "Kürşad Efe", "Aize", "Şerife Mina"];
  const DEFAULT_SUBTITLE = "Kartal";
  const SUBTITLE_KEY = "chamak-subtitle";
  const SERVER_KEY = "chamak-server";

  const loginView = document.getElementById("login-view");
  const chatView = document.getElementById("chat-view");
  const loginForm = document.getElementById("login-form");
  const loginError = document.getElementById("login-error");
  const usernameInput = document.getElementById("username");
  const familyCodeInput = document.getElementById("family-code");
  const serverInput = document.getElementById("server-input");
  const subtitleSelect = document.getElementById("subtitle-select");
  const brandSubtitle = document.getElementById("brand-subtitle");
  const chatSubtitle = document.getElementById("chat-subtitle");
  const peerName = document.getElementById("peer-name");
  const presence = document.getElementById("presence");
  const messagesEl = document.getElementById("messages");
  const composer = document.getElementById("composer");
  const messageInput = document.getElementById("message-input");
  const chatError = document.getElementById("chat-error");
  const logoutBtn = document.getElementById("logout-btn");
  const voiceBtn = document.getElementById("voice-btn");
  const photoBtn = document.getElementById("photo-btn");
  const cameraBtn = document.getElementById("camera-btn");
  const photoInput = document.getElementById("photo-input");
  const cameraInput = document.getElementById("camera-input");
  const jobBtn = document.getElementById("job-btn");
  const jobPanel = document.getElementById("job-panel");
  const jobForm = document.getElementById("job-form");
  const jobTitle = document.getElementById("job-title");
  const jobAt = document.getElementById("job-at");
  const jobWho = document.getElementById("job-who");
  const jobError = document.getElementById("job-error");
  const jobClose = document.getElementById("job-close");
  const jobList = document.getElementById("job-list");
  const jobAlert = document.getElementById("job-alert");
  const jobAlertText = document.getElementById("job-alert-text");
  const jobAlertClose = document.getElementById("job-alert-close");
  const callBtn = document.getElementById("call-btn");
  const callPanel = document.getElementById("call-panel");
  const callStatus = document.getElementById("call-status");
  const callAccept = document.getElementById("call-accept");
  const callReject = document.getElementById("call-reject");
  const callHangup = document.getElementById("call-hangup");
  const localVideo = document.getElementById("local-video");
  const remoteVideo = document.getElementById("remote-video");

  const params = new URLSearchParams(location.search);

  const state = {
    token: sessionStorage.getItem("chamak-token") || "",
    username: sessionStorage.getItem("chamak-user") || "",
    peer: sessionStorage.getItem("chamak-peer") || "",
    server: "",
    subtitle: DEFAULT_SUBTITLE,
    socket: null,
    reconnectTimer: null,
    recorder: null,
    recordChunks: [],
    recordStream: null,
    pc: null,
    localStream: null,
    callRole: "",
    jobs: [],
    shownAlerts: new Set(),
  };

  const rtcConfig = {
    iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
  };

  function fillSubtitleSelect(select) {
    select.innerHTML = "";
    for (const name of SUBTITLES) {
      const option = document.createElement("option");
      option.value = name;
      option.textContent = name;
      select.appendChild(option);
    }
  }

  function readStoredSubtitle() {
    const fromQuery = params.get("subtitle");
    if (fromQuery && SUBTITLES.includes(fromQuery)) return fromQuery;
    const stored = localStorage.getItem(SUBTITLE_KEY);
    if (stored && SUBTITLES.includes(stored)) return stored;
    return DEFAULT_SUBTITLE;
  }

  function applySubtitle(name) {
    const subtitle = SUBTITLES.includes(name) ? name : DEFAULT_SUBTITLE;
    state.subtitle = subtitle;
    localStorage.setItem(SUBTITLE_KEY, subtitle);
    brandSubtitle.textContent = subtitle;
    chatSubtitle.textContent = subtitle;
    subtitleSelect.value = subtitle;
    document.title = "hirrim";
  }

  function normalizeServer(value) {
    let next = String(value || "").trim();
    if (!next) next = location.origin;
    if (!/^https?:\/\//i.test(next)) next = `http://${next}`;
    return next.replace(/\/+$/, "");
  }

  function readStoredServer() {
    const fromQuery = params.get("server");
    if (fromQuery) return normalizeServer(fromQuery);
    const stored = localStorage.getItem(SERVER_KEY);
    if (stored) return normalizeServer(stored);
    if (location.protocol === "http:" || location.protocol === "https:") {
      return location.origin;
    }
    return "http://127.0.0.1:3000";
  }

  function applyServer(value) {
    state.server = normalizeServer(value);
    localStorage.setItem(SERVER_KEY, state.server);
    serverInput.value = state.server;
  }

  function apiUrl(path) {
    return `${state.server}${path}`;
  }

  function showError(el, text) {
    if (!text) {
      el.hidden = true;
      el.textContent = "";
      return;
    }
    el.hidden = false;
    el.textContent = text;
  }

  function formatTime(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return new Intl.DateTimeFormat("tr-TR", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  }

  function renderMessages(messages) {
    messagesEl.innerHTML = "";
    if (!messages.length) {
      const empty = document.createElement("p");
      empty.className = "empty";
      empty.textContent = "Henüz mesaj yok. İlk mesajı siz yazın.";
      messagesEl.appendChild(empty);
      return;
    }
    for (const message of messages) {
      appendMessage(message, false);
    }
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function appendMessage(message, scroll = true) {
    const empty = messagesEl.querySelector(".empty");
    if (empty) empty.remove();
    if (messagesEl.querySelector(`[data-id="${message.id}"]`)) return;

    const bubble = document.createElement("article");
    bubble.className = `bubble ${message.from === state.username ? "mine" : "theirs"}`;
    bubble.dataset.id = message.id;

    if (message.type === "voice" && message.audioId) {
      const label = document.createElement("div");
      label.className = "voice-label";
      label.textContent = "Sesli mesaj";
      const audio = document.createElement("audio");
      audio.controls = true;
      audio.preload = "none";
      bubble.append(label, audio);
      fetch(apiUrl(`/api/voice/${encodeURIComponent(message.audioId)}`), {
        headers: { Authorization: `Bearer ${state.token}` },
      })
        .then((response) => {
          if (!response.ok) throw new Error("ses yok");
          return response.blob();
        })
        .then((blob) => {
          audio.src = URL.createObjectURL(blob);
        })
        .catch(() => {
          label.textContent = "Sesli mesaj yüklenemedi";
        });
    } else if (message.type === "image" && message.photoId) {
      const img = document.createElement("img");
      img.className = "chat-photo";
      img.alt = "Fotoğraf";
      bubble.append(img);
      fetch(apiUrl(`/api/photo/${encodeURIComponent(message.photoId)}`), {
        headers: { Authorization: `Bearer ${state.token}` },
      })
        .then((response) => {
          if (!response.ok) throw new Error("foto yok");
          return response.blob();
        })
        .then((blob) => {
          img.src = URL.createObjectURL(blob);
        })
        .catch(() => {
          img.replaceWith(document.createTextNode("Fotoğraf yüklenemedi"));
        });
    } else {
      const text = document.createElement("div");
      text.className = "text";
      text.textContent = message.text;
      bubble.append(text);
    }

    const time = document.createElement("time");
    time.dateTime = message.ts;
    time.textContent = formatTime(message.ts);
    bubble.append(time);
    messagesEl.appendChild(bubble);
    if (scroll) messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function setPresence(online) {
    const peerOnline = Array.isArray(online) && online.includes(state.peer);
    presence.textContent = peerOnline
      ? `${state.peer} çevrimiçi`
      : `${state.peer} çevrimdışı`;
    presence.classList.toggle("online", peerOnline);
  }

  function showLogin() {
    chatView.hidden = true;
    loginView.hidden = false;
    familyCodeInput.value = "";
    messagesEl.innerHTML = "";
    peerName.textContent = "Karşı taraf";
    presence.textContent = "Bağlantı kuruluyor…";
    presence.classList.remove("online");
    showError(chatError, "");
    messageInput.value = "";
    jobPanel.hidden = true;
    jobAlert.hidden = true;
    jobList.innerHTML = "";
    state.jobs = [];
  }

  function showChat() {
    loginView.hidden = true;
    chatView.hidden = false;
    peerName.textContent = state.peer;
    messageInput.focus();
  }

  function saveSession(payload) {
    state.token = payload.token;
    state.username = payload.username;
    state.peer = payload.peer;
    sessionStorage.setItem("chamak-token", state.token);
    sessionStorage.setItem("chamak-user", state.username);
    sessionStorage.setItem("chamak-peer", state.peer);
    sessionStorage.setItem("chamak-session-server", state.server);
  }

  function clearSession() {
    state.token = "";
    state.username = "";
    state.peer = "";
    sessionStorage.removeItem("chamak-token");
    sessionStorage.removeItem("chamak-user");
    sessionStorage.removeItem("chamak-peer");
    sessionStorage.removeItem("chamak-session-server");
  }

  function wsUrl() {
    const url = new URL(state.server);
    const protocol = url.protocol === "https:" ? "wss:" : "ws:";
    return `${protocol}//${url.host}/ws?token=${encodeURIComponent(state.token)}`;
  }

  function connectSocket() {
    if (!state.token) return;
    if (state.socket && (state.socket.readyState === 0 || state.socket.readyState === 1)) {
      return;
    }

    const socket = new WebSocket(wsUrl());
    state.socket = socket;

    socket.addEventListener("open", () => {
      showError(chatError, "");
    });

    socket.addEventListener("message", (event) => {
      let payload;
      try {
        payload = JSON.parse(event.data);
      } catch {
        return;
      }
      if (payload.type === "hello") {
        state.username = payload.username;
        state.peer = payload.peer;
        peerName.textContent = state.peer;
        renderMessages(payload.messages || []);
        setPresence(payload.online || []);
        applyJobs(payload.jobs || []);
      } else if (payload.type === "message" && payload.message) {
        appendMessage(payload.message);
      } else if (payload.type === "presence") {
        setPresence(payload.online || []);
      } else if (payload.type === "jobs-updated") {
        applyJobs(payload.jobs || []);
      } else if (payload.type === "job-alert" && payload.job) {
        showJobAlert(payload.job);
      } else if (payload.type === "error") {
        showError(chatError, payload.error || "Bir hata oluştu.");
      } else if (payload.type && payload.type.startsWith("call-")) {
        handleCallSignal(payload);
      } else if (payload.type && payload.type.startsWith("webrtc-")) {
        handleRtcSignal(payload);
      }
    });

    socket.addEventListener("close", () => {
      if (state.socket === socket) state.socket = null;
      if (!state.token) return;
      presence.textContent = "Bağlantı koptu, yeniden deneniyor…";
      presence.classList.remove("online");
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = setTimeout(connectSocket, 1200);
    });
  }

  async function restoreSession() {
    const sessionServer = sessionStorage.getItem("chamak-session-server");
    if (sessionServer) applyServer(sessionServer);
    if (!state.token) {
      showLogin();
      return;
    }
    try {
      const response = await fetch(apiUrl("/api/me"), {
        headers: { Authorization: `Bearer ${state.token}` },
      });
      if (!response.ok) throw new Error("oturum yok");
      const payload = await response.json();
      state.username = payload.username;
      state.peer = payload.peer;
      showChat();
      connectSocket();
      prepareNotifications();
      loadJobs();
    } catch {
      clearSession();
      showLogin();
    }
  }

  fillSubtitleSelect(subtitleSelect);
  applySubtitle(readStoredSubtitle());
  applyServer(readStoredServer());
  if (params.get("embed") === "1") {
    document.body.classList.add("embed");
  }

  subtitleSelect.addEventListener("change", () => applySubtitle(subtitleSelect.value));
  serverInput.addEventListener("change", () => applyServer(serverInput.value));

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    showError(loginError, "");
    applyServer(serverInput.value);
    applySubtitle(subtitleSelect.value);
    try {
      const health = await fetch(apiUrl("/api/health"));
      if (!health.ok) throw new Error("health");
      const response = await fetch(apiUrl("/api/login"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: usernameInput.value,
          familyCode: familyCodeInput.value,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        showError(loginError, payload.error || "Giriş yapılamadı.");
        return;
      }
      saveSession(payload);
      showChat();
      connectSocket();
      prepareNotifications();
      loadJobs();
    } catch {
      showError(loginError, "Sunucuya bağlanılamadı. Adresi kontrol edin.");
    }
  });

  composer.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = messageInput.value.trim();
    if (!text) return;
    if (!state.socket || state.socket.readyState !== 1) {
      showError(chatError, "Bağlantı yok. Mesaj gönderilemedi.");
      return;
    }
    state.socket.send(JSON.stringify({ type: "message", text }));
    messageInput.value = "";
    messageInput.focus();
  });

  messageInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      composer.requestSubmit();
    }
  });

  function sendSignal(payload) {
    if (!state.socket || state.socket.readyState !== 1) {
      showError(chatError, "Bağlantı yok.");
      return false;
    }
    state.socket.send(JSON.stringify(payload));
    return true;
  }

  function showCallPanel(status) {
    callPanel.hidden = false;
    callStatus.textContent = status;
  }

  function hideCallPanel() {
    callPanel.hidden = true;
    callAccept.hidden = true;
    callReject.hidden = true;
  }

  async function getCallMedia() {
    return navigator.mediaDevices.getUserMedia({ audio: true, video: true });
  }

  function attachLocal(stream) {
    state.localStream = stream;
    localVideo.srcObject = stream;
  }

  function createPeer() {
    if (state.pc) state.pc.close();
    const pc = new RTCPeerConnection(rtcConfig);
    state.pc = pc;
    if (state.localStream) {
      for (const track of state.localStream.getTracks()) {
        pc.addTrack(track, state.localStream);
      }
    }
    pc.ontrack = (event) => {
      remoteVideo.srcObject = event.streams[0];
    };
    pc.pendingCandidates = [];
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sendSignal({ type: "webrtc-ice", candidate: event.candidate });
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed") {
        callStatus.textContent =
          "Doğrudan bağlantı kurulamadı. Aynı yerel ağda deneyin.";
      }
    };
    return pc;
  }

  async function startCall() {
    try {
      const stream = await getCallMedia();
      attachLocal(stream);
      state.callRole = "caller";
      showCallPanel("Karşı taraf aranıyor…");
      callAccept.hidden = true;
      callReject.hidden = true;
      sendSignal({ type: "call-invite" });
    } catch {
      showError(chatError, "Kamera veya mikrofon açılamadı.");
    }
  }

  async function acceptCall() {
    try {
      const stream = await getCallMedia();
      attachLocal(stream);
      state.callRole = "callee";
      callAccept.hidden = true;
      callReject.hidden = true;
      showCallPanel("Bağlanıyor…");
      sendSignal({ type: "call-accept" });
    } catch {
      showError(chatError, "Kamera veya mikrofon açılamadı.");
      sendSignal({ type: "call-reject" });
      endCall(false);
    }
  }

  function endCall(notify) {
    if (notify) sendSignal({ type: "call-hangup" });
    if (state.pc) {
      state.pc.close();
      state.pc = null;
    }
    if (state.localStream) {
      state.localStream.getTracks().forEach((track) => track.stop());
      state.localStream = null;
    }
    localVideo.srcObject = null;
    remoteVideo.srcObject = null;
    state.callRole = "";
    hideCallPanel();
  }

  async function handleCallSignal(payload) {
    if (payload.type === "call-invite") {
      state.callRole = "callee";
      showCallPanel(`${payload.from || "Karşı taraf"} görüntülü arıyor`);
      callAccept.hidden = false;
      callReject.hidden = false;
    } else if (payload.type === "call-accept" && state.callRole === "caller") {
      const pc = createPeer();
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      sendSignal({ type: "webrtc-offer", sdp: pc.localDescription });
      showCallPanel("Bağlanıyor…");
    } else if (payload.type === "call-reject") {
      endCall(false);
      showError(chatError, "Görüntülü arama reddedildi.");
    } else if (payload.type === "call-hangup") {
      endCall(false);
    }
  }

  async function handleRtcSignal(payload) {
    try {
      if (payload.type === "webrtc-offer") {
        const pc = createPeer();
        await pc.setRemoteDescription(payload.sdp);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendSignal({ type: "webrtc-answer", sdp: pc.localDescription });
        showCallPanel("Görüşme sürüyor");
      } else if (payload.type === "webrtc-answer" && state.pc) {
        await state.pc.setRemoteDescription(payload.sdp);
        showCallPanel("Görüşme sürüyor");
      } else if (payload.type === "webrtc-ice" && payload.candidate) {
        if (state.pc && state.pc.remoteDescription) {
          await state.pc.addIceCandidate(payload.candidate);
        } else if (state.pc) {
          state.pc.pendingCandidates.push(payload.candidate);
        }
      }
      if (state.pc && state.pc.remoteDescription && state.pc.pendingCandidates?.length) {
        const queued = state.pc.pendingCandidates.splice(0);
        for (const candidate of queued) {
          await state.pc.addIceCandidate(candidate);
        }
      }
    } catch {
      callStatus.textContent = "Görüntülü arama bağlanamadı.";
    }
  }

  async function toggleVoice() {
    if (state.recorder && state.recorder.state === "recording") {
      state.recorder.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : "";
      const recorder = new MediaRecorder(
        stream,
        mime ? { mimeType: mime } : undefined
      );
      state.recorder = recorder;
      state.recordChunks = [];
      state.recordStream = stream;
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size) state.recordChunks.push(event.data);
      };
      recorder.onstop = async () => {
        voiceBtn.classList.remove("recording");
        voiceBtn.textContent = "Ses";
        stream.getTracks().forEach((track) => track.stop());
        const blob = new Blob(state.recordChunks, {
          type: recorder.mimeType || "audio/webm",
        });
        if (!blob.size) return;
        try {
          const response = await fetch(apiUrl("/api/voice"), {
            method: "POST",
            headers: {
              Authorization: `Bearer ${state.token}`,
              "Content-Type": blob.type || "audio/webm",
            },
            body: blob,
          });
          if (!response.ok) {
            const payload = await response.json().catch(() => ({}));
            showError(chatError, payload.error || "Sesli mesaj gönderilemedi.");
          }
        } catch {
          showError(chatError, "Sesli mesaj gönderilemedi.");
        }
      };
      recorder.start();
      voiceBtn.classList.add("recording");
      voiceBtn.textContent = "Durdur";
    } catch {
      showError(chatError, "Mikrofon açılamadı.");
    }
  }

  async function sendPhotoBlob(blob) {
    if (!blob || !blob.size) return;
    if (blob.size > 2 * 1024 * 1024) {
      showError(chatError, "Fotoğraf en fazla 2 MB olabilir.");
      return;
    }
    try {
      const response = await fetch(apiUrl("/api/photo"), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${state.token}`,
          "Content-Type": blob.type || "image/jpeg",
        },
        body: blob,
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        showError(chatError, payload.error || "Fotoğraf gönderilemedi.");
      } else {
        showError(chatError, "");
      }
    } catch {
      showError(chatError, "Fotoğraf gönderilemedi.");
    }
  }

  async function sendPhotoFile(file) {
    if (!file) return;
    await sendPhotoBlob(file);
  }

  async function captureFromCamera() {
    const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (mobile || !navigator.mediaDevices?.getUserMedia) {
      cameraInput.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      const video = document.createElement("video");
      video.playsInline = true;
      video.srcObject = stream;
      await video.play();
      await new Promise((resolve) => {
        if (video.videoWidth) resolve();
        else video.onloadeddata = resolve;
      });
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
      stream.getTracks().forEach((track) => track.stop());
      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.86)
      );
      await sendPhotoBlob(blob);
    } catch {
      cameraInput.click();
    }
  }

  photoBtn.addEventListener("click", () => photoInput.click());
  cameraBtn.addEventListener("click", captureFromCamera);
  photoInput.addEventListener("change", () => {
    sendPhotoFile(photoInput.files && photoInput.files[0]);
    photoInput.value = "";
  });
  cameraInput.addEventListener("change", () => {
    sendPhotoFile(cameraInput.files && cameraInput.files[0]);
    cameraInput.value = "";
  });

  voiceBtn.addEventListener("click", toggleVoice);
  callBtn.addEventListener("click", startCall);
  callAccept.addEventListener("click", acceptCall);
  callReject.addEventListener("click", () => {
    sendSignal({ type: "call-reject" });
    endCall(false);
  });
  callHangup.addEventListener("click", () => endCall(true));

  function whoLabel(who) {
    if (who === "peer") return "Karşı taraf";
    if (who === "both") return "İkimiz";
    return "Ben";
  }

  function formatJobTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleString("tr-TR", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  function defaultJobTime() {
    const next = new Date(Date.now() + 5 * 60 * 1000);
    next.setSeconds(0, 0);
    const pad = (n) => String(n).padStart(2, "0");
    return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}T${pad(next.getHours())}:${pad(next.getMinutes())}`;
  }

  function myJobs(jobs) {
    return (jobs || []).filter((job) =>
      (job.targets || []).some(
        (target) => String(target).toLocaleLowerCase("tr-TR") === String(state.username).toLocaleLowerCase("tr-TR")
      )
    );
  }

  function scheduleNativeJobs(jobs) {
    const mine = myJobs(jobs).filter((job) => !job.fired);
    if (window.HirrimNative && typeof window.HirrimNative.syncJobs === "function") {
      window.HirrimNative.syncJobs(JSON.stringify(mine));
    }
    if (window.chamakDesktop && typeof window.chamakDesktop.syncJobs === "function") {
      window.chamakDesktop.syncJobs(mine);
    }
  }

  function renderJobs(jobs) {
    jobList.innerHTML = "";
    const upcoming = (jobs || []).filter((job) => !job.fired);
    if (!upcoming.length) {
      const empty = document.createElement("p");
      empty.className = "job-note";
      empty.textContent = "Kayıtlı iş yok.";
      jobList.appendChild(empty);
      return;
    }
    for (const job of upcoming) {
      const item = document.createElement("div");
      item.className = "job-item";
      const text = document.createElement("div");
      text.innerHTML = "";
      const title = document.createElement("strong");
      title.textContent = job.title;
      const meta = document.createElement("small");
      meta.textContent = `${formatJobTime(job.at)} · ${whoLabel(job.who)}`;
      text.append(title, meta);
      item.appendChild(text);
      if (job.createdBy === state.username) {
        const del = document.createElement("button");
        del.type = "button";
        del.className = "ghost";
        del.textContent = "Sil";
        del.addEventListener("click", () => deleteJob(job.id));
        item.appendChild(del);
      }
      jobList.appendChild(item);
    }
  }

  function applyJobs(jobs) {
    state.jobs = Array.isArray(jobs) ? jobs : [];
    renderJobs(state.jobs);
    scheduleNativeJobs(state.jobs);
  }

  async function loadJobs() {
    try {
      const response = await fetch(apiUrl("/api/jobs"), {
        headers: { Authorization: `Bearer ${state.token}` },
      });
      if (!response.ok) return;
      const payload = await response.json();
      applyJobs(payload.jobs || []);
    } catch {
      // ignore
    }
  }

  async function deleteJob(id) {
    try {
      await fetch(apiUrl(`/api/jobs/${encodeURIComponent(id)}`), {
        method: "DELETE",
        headers: { Authorization: `Bearer ${state.token}` },
      });
      await loadJobs();
    } catch {
      showError(jobError, "İş silinemedi.");
    }
  }

  function showJobAlert(job) {
    if (!job || !job.id || state.shownAlerts.has(job.id)) return;
    state.shownAlerts.add(job.id);
    jobAlert.hidden = false;
    jobAlertText.textContent = job.title;
    if (window.Notification && Notification.permission === "granted") {
      try {
        new Notification("hirrim", { body: job.title });
      } catch {
        // ignore
      }
    }
    if (window.HirrimNative && typeof window.HirrimNative.showNow === "function") {
      window.HirrimNative.showNow(job.title);
    }
    if (window.chamakDesktop && typeof window.chamakDesktop.showToast === "function") {
      window.chamakDesktop.showToast(job.title);
    }
    loadJobs();
  }

  async function prepareNotifications() {
    if (window.Notification && Notification.permission === "default") {
      try {
        await Notification.requestPermission();
      } catch {
        // ignore
      }
    }
    if (window.HirrimNative && typeof window.HirrimNative.requestNotifications === "function") {
      window.HirrimNative.requestNotifications();
    }
  }

  jobBtn.addEventListener("click", () => {
    jobPanel.hidden = !jobPanel.hidden;
    if (!jobPanel.hidden) {
      if (!jobAt.value) jobAt.value = defaultJobTime();
      loadJobs();
      jobTitle.focus();
    }
  });
  jobClose.addEventListener("click", () => {
    jobPanel.hidden = true;
  });
  jobAlertClose.addEventListener("click", () => {
    jobAlert.hidden = true;
  });
  jobForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    showError(jobError, "");
    const local = jobAt.value;
    if (!local) {
      showError(jobError, "Tarih ve saat seçin.");
      return;
    }
    try {
      const response = await fetch(apiUrl("/api/jobs"), {
        method: "POST",
        headers: {
          Authorization: `Bearer ${state.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: jobTitle.value,
          at: new Date(local).toISOString(),
          who: jobWho.value,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        showError(jobError, payload.error || "İş kaydedilemedi.");
        return;
      }
      jobTitle.value = "";
      jobAt.value = defaultJobTime();
      await loadJobs();
    } catch {
      showError(jobError, "İş kaydedilemedi.");
    }
  });

  logoutBtn.addEventListener("click", async () => {
    const token = state.token;
    const server = state.server;
    clearSession();
    endCall(true);
    clearTimeout(state.reconnectTimer);
    if (state.socket) {
      state.socket.close();
      state.socket = null;
    }
    if (token) {
      fetch(`${server}/api/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    showLogin();
  });

  restoreSession();
})();
