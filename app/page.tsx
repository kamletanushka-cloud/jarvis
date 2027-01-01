"use client";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";

type Message = { role: "user" | "model"; text: string };
type Status = "idle" | "listening" | "thinking" | "speaking";
type Line = { who: "YOU" | "J.A.R.V.I.S."; text: string };
type AudioPayload = { mimeType: string; data: string };
const GREETING: Message = { role: "model", text: "Good evening, Tanushka. All systems are online. How may I assist you?" };
const VOICE_RULE = "\n[Voice conversation: reply in maximum 15 words, friendly and natural, no markdown, no emojis.]";
if (typeof window !== "undefined") fetch("/api/chat", { method: "GET" }).catch(() => {});

function Reactor({ status, mini = false }: { status: Status; mini?: boolean }) {
  return (
    <span className={`reactor ${mini ? "reactor-mini" : ""} st-${status}`} aria-hidden="true">
      <i className="ticks" /><i className="seg seg-outer" /><i className="ring-dashed" />
      <i className="seg seg-inner" /><i className="core" />
    </span>
  );
}

export default function Home() {
  const [view, setView] = useState<"reactor" | "chat">("reactor");
  const [messages, setMessages] = useState<Message[]>([GREETING]);
  const [input, setInput] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [log, setLog] = useState<Line[]>([{ who: "J.A.R.V.I.S.", text: GREETING.text }]);
  const [recording, setRecording] = useState(false);
  const [wakeOn, setWakeOn] = useState(false);
  const [temp, setTemp] = useState(0.8);
  const [tokens, setTokens] = useState(500);
  const [mode, setMode] = useState("nova");
  const [panel, setPanel] = useState<"none" | "settings" | "modes">("none");
  const [image, setImage] = useState<{ mimeType: string; data: string; name: string } | null>(null);
  const recognitionRef = useRef<any>(null);
  const wakeRef = useRef<any>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const silenceTimerRef = useRef<any>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const messagesRef = useRef<Message[]>([GREETING]);
  const busyRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("jarvis-messages");
      if (saved) { const m = JSON.parse(saved); if (Array.isArray(m) && m.length) { setMessages(m); messagesRef.current = m; } }
    } catch {}
  }, []);
  useEffect(() => { messagesRef.current = messages; try { localStorage.setItem("jarvis-messages", JSON.stringify(messages.slice(-40))); } catch {} }, [messages]);
  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, view]);

  function speak(text: string) {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const clean = text.replace(/[*#`_>\[\]]/g, "").slice(0, 400);
    const u = new SpeechSynthesisUtterance(clean);
    u.rate = 1.12; u.pitch = 0.9; u.lang = "en-IN";
    const voices = window.speechSynthesis.getVoices();
    u.voice = voices.find((v) => /en[-_]IN/i.test(v.lang)) || voices.find((v) => /en[-_]GB/i.test(v.lang)) || voices[0] || null;
    u.onstart = () => setStatus("speaking");
    u.onend = () => setStatus("idle");
    u.onerror = () => setStatus("idle");
    window.speechSynthesis.speak(u);
  }
  function primeSpeech() {
    try {
      if (!("speechSynthesis" in window)) return;
      const u = new SpeechSynthesisUtterance(" ");
      u.volume = 0;
      window.speechSynthesis.speak(u);
    } catch {}
  }

  async function send(text: string, spoken = false, audio?: AudioPayload) {
    const display = audio ? "🎙 Voice message…" : text.trim();
    if ((!display && !image) || busyRef.current) return;
    busyRef.current = true;
    const userMsg: Message = { role: "user", text: audio ? "(voice message)" : display };
    const history = [...messagesRef.current, userMsg];
    setMessages(history);
    setLog((l) => [...l.slice(-5), { who: "YOU", text: display }]);
    setStatus("thinking");
    const payloadMessages: any[] = history.slice(-8).map((m) => ({ role: m.role, text: m.text }));
    if (spoken && !audio) payloadMessages[payloadMessages.length - 1].text += VOICE_RULE;
    if (image && !audio) payloadMessages[payloadMessages.length - 1].image = { mimeType: image.mimeType, data: image.data };
    if (audio) { payloadMessages[payloadMessages.length - 1].text = ""; payloadMessages[payloadMessages.length - 1].audio = audio; }
    setImage(null);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: payloadMessages, temperature: temp, maxTokens: spoken ? 80 : tokens, thinkingBudget: 0, mode }),
      });
      if (!res.ok || !res.body) throw new Error("bad response");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let raw = ""; let reply = ""; let transcriptDone = !audio; let earlySpoken = false;
      setMessages([...history, { role: "model", text: "…" }]);
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        raw += decoder.decode(value, { stream: true });
        if (!transcriptDone) {
          const idx = raw.indexOf("\n");
          if (idx < 0) continue;
          const transcript = raw.slice(0, idx).replace(/^TRANSCRIPT:\s*/i, "").trim();
          transcriptDone = true;
          if (transcript) setLog((l) => { const c = [...l]; for (let i = c.length - 1; i >= 0; i--) if (c[i].who === "YOU") { c[i] = { who: "YOU", text: transcript }; break; } return c; });
          reply = raw.slice(idx + 1);
        } else reply = audio ? raw.slice(raw.indexOf("\n") + 1) : raw;
        if (reply) setMessages([...history, { role: "model", text: reply }]);
        if (spoken && !earlySpoken && reply.length > 40) { earlySpoken = true; speak(reply); }
      }
      reply = reply.trim() || "No response.";
      setMessages([...history, { role: "model", text: reply }]);
      setLog((l) => [...l.slice(-5), { who: "J.A.R.V.I.S.", text: reply }]);
      if (spoken && !earlySpoken) speak(reply); else if (!spoken) setStatus("idle");
    } catch {
      const msg = "Connection issue. Please try again in a moment.";
      setMessages([...history, { role: "model", text: msg }]);
      setLog((l) => [...l.slice(-5), { who: "J.A.R.V.I.S.", text: msg }]);
      setStatus("idle");
    } finally { busyRef.current = false; }
  }

  function stopRecording() {
    if (silenceTimerRef.current) { clearInterval(silenceTimerRef.current); silenceTimerRef.current = null; }
    try { recorderRef.current?.stop(); } catch {}
  }
  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      streamRef.current = stream;
      const mimeType = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg"].find((t) => { try { return MediaRecorder.isTypeSupported(t); } catch { return false; } });
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 64000 } : undefined);
      recorderRef.current = recorder;
      chunksRef.current = [];
      recorder.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
      recorder.onstop = async () => {
        setRecording(false);
        streamRef.current?.getTracks().forEach((t) => t.stop());
        try { await audioCtxRef.current?.close(); } catch {}
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType || "audio/mp4" });
        if (blob.size < 1000) { setStatus("idle"); setLog((l) => [...l.slice(-5), { who: "J.A.R.V.I.S.", text: "I did not hear anything. Tap the reactor and speak close to the mic." }]); return; }
        const data = await new Promise<string>((resolve) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(",")[1] || ""); r.readAsDataURL(blob); });
        const cleanMime = (blob.type || "audio/mp4").split(";")[0];
        send("", true, { mimeType: cleanMime, data });
      };
      recorder.start(250);
      setRecording(true);
      setStatus("listening");
      try {
        const Ctx = window.AudioContext || (window as any).webkitAudioContext;
        const ctx = new Ctx(); audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser(); analyser.fftSize = 512;
        source.connect(analyser);
        const buf = new Uint8Array(analyser.fftSize);
        let heard = false; let silentSince = 0; const started = Date.now();
        silenceTimerRef.current = setInterval(() => {
          analyser.getByteTimeDomainData(buf);
          let sum = 0; for (const v of buf) { const d = (v - 128) / 128; sum += d * d; }
          const rms = Math.sqrt(sum / buf.length);
          if (rms > 0.02) { heard = true; silentSince = 0; }
          else if (heard && !silentSince) silentSince = Date.now();
          if ((heard && silentSince && Date.now() - silentSince > 1600) || Date.now() - started > 15000) stopRecording();
        }, 200);
      } catch {}
    } catch {
      setStatus("idle"); setRecording(false);
      setLog((l) => [...l.slice(-5), { who: "J.A.R.V.I.S.", text: "Microphone blocked. Allow mic access for this site in your browser settings, then tap the reactor again." }]);
    }
  }

  function toggleVoice() {
    primeSpeech();
    if (recording) { stopRecording(); return; }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      //@ts-ignore
      if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined") { startRecording(); return; }
      setLog((l) => [...l.slice(-5), { who: "J.A.R.V.I.S.", text: "Voice input is not supported in this browser. Please type in chat instead." }]);
      return;
    }
    if (recognitionRef.current) { try { recognitionRef.current.stop(); } catch {} recognitionRef.current = null; setStatus("idle"); return; }
    const rec = new SR();
    rec.lang = "en-IN"; rec.interimResults = false; rec.maxAlternatives = 1;
    rec.onstart = () => setStatus("listening");
    rec.onresult = (e: any) => { const t = e.results[0][0].transcript; recognitionRef.current = null; send(t, true); };
    //@ts-ignore
    rec.onerror = () => { recognitionRef.current = null; setStatus("idle"); if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined") startRecording(); };
    rec.onend = () => { if (recognitionRef.current === rec) { recognitionRef.current = null; setStatus((s) => (s === "listening" ? "idle" : s)); } };
    recognitionRef.current = rec;
    try { rec.start(); } catch { recognitionRef.current = null; startRecording(); }
  }

  function toggleWake() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { setLog((l) => [...l.slice(-5), { who: "J.A.R.V.I.S.", text: "Wake word needs Chrome speech recognition. On this phone, tap the reactor to talk." }]); return; }
    if (wakeRef.current) { try { wakeRef.current.stop(); } catch {} wakeRef.current = null; setWakeOn(false); return; }
    const rec = new SR();
    rec.lang = "en-IN"; rec.continuous = true; rec.interimResults = true;
    rec.onresult = (e: any) => {
      const last = e.results[e.results.length - 1];
      const t = String(last[0].transcript || "").toLowerCase();
      if (t.includes("jarvis")) { try { rec.stop(); } catch {} wakeRef.current = null; setWakeOn(false); toggleVoice(); }
    };
    rec.onend = () => { if (wakeRef.current === rec) { try { rec.start(); } catch {} } };
    wakeRef.current = rec; setWakeOn(true);
    try { rec.start(); } catch {}
  }

  function onImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setImage({ mimeType: file.type, data: String(reader.result).split(",")[1] || "", name: file.name });
    reader.readAsDataURL(file);
  }
  const statusLabel = recording ? "LISTENING — TAP TO STOP" : status === "listening" ? "LISTENING" : status === "thinking" ? "THINKING" : status === "speaking" ? "SPEAKING" : "TAP REACTOR TO TALK";

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand">J.A.R.V.I.S. <span>by Tanushka Kamle</span></div>
        <nav className="top-actions">
          <button className={wakeOn ? "chip chip-on" : "chip"} onClick={toggleWake}>{wakeOn ? "◉ Wake: ON" : "◎ Wake word"}</button>
          <button className="chip" onClick={() => setPanel(panel === "modes" ? "none" : "modes")}>Modes</button>
          <button className="chip" onClick={() => setPanel(panel === "settings" ? "none" : "settings")}>⚙</button>
          <button className="chip" onClick={() => setView(view === "chat" ? "reactor" : "chat")}>{view === "chat" ? "Reactor" : "Chat"}</button>
        </nav>
      </header>
      {panel === "modes" && (
        <section className="panel">
          {[["nova", "◉ Nova — everyday"], ["movie", "🎬 Cinema"], ["beauty", "💄 Beauty"], ["code", "💻 Code"]].map(([id, label]) => (
            <button key={id} className={mode === id ? "mode mode-on" : "mode"} onClick={() => { setMode(id); setPanel("none"); }}>{label}</button>
          ))}
        </section>
      )}
      {panel === "settings" && (
        <section className="panel settings">
          <label>Creativity {temp.toFixed(1)}<input type="range" min="0" max="1" step="0.1" value={temp} onChange={(e) => setTemp(Number(e.target.value))} /></label>
          <label>Reply length {tokens}<input type="range" min="100" max="800" step="50" value={tokens} onChange={(e) => setTokens(Number(e.target.value))} /></label>
          <button className="mode" onClick={() => { setMessages([GREETING]); setLog([{ who: "J.A.R.V.I.S.", text: GREETING.text }]); }}>Clear conversation</button>
        </section>
      )}
      {view === "reactor" ? (
        <section className="stage">
          <div className="hud hud-left"><span>SYS</span><b>ONLINE</b><span>MODE</span><b>{mode.toUpperCase()}</b></div>
          <button className="reactor-btn" onClick={toggleVoice} aria-label="Tap to talk to JARVIS">
            <Reactor status={status} />
          </button>
          <div className="hud hud-right"><span>VOICE</span><b>{recording ? "REC" : "READY"}</b><span>LINK</span><b>SECURE</b></div>
          <p className="status">{statusLabel}</p>
          <div className="log">
            {log.map((l, i) => <p key={i}><b>{l.who}</b> {l.text}</p>)}
          </div>
        </section>
      ) : (
        <section className="chat">
          <div className="chat-head"><Reactor status={status} mini /><span>{statusLabel}</span></div>
          <div className="messages">
            {messages.map((m, i) => (
              <div key={i} className={m.role === "user" ? "bubble user" : "bubble model"}>
                {m.role === "model" ? <ReactMarkdown>{m.text}</ReactMarkdown> : m.text}
              </div>
            ))}
            <div ref={chatEndRef} />
          </div>
          {image && <p className="attached">🖼 {image.name} <button onClick={() => setImage(null)}>✕</button></p>}
          <form className="composer" onSubmit={(e) => { e.preventDefault(); const t = input; setInput(""); send(t || "Describe this image."); }}>
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={onImage} />
            <button type="button" className="icon-btn" onClick={() => fileRef.current?.click()} aria-label="Attach image">＋</button>
            <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask JARVIS…" />
            <button type="button" className="icon-btn" onClick={toggleVoice} aria-label="Voice input">🎙</button>
            <button type="submit" className="send-btn">Send</button>
          </form>
        </section>
      )}
    </main>
  );
}
