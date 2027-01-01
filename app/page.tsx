"use client";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
type Message = { role: "user" | "model"; text: string };
type Status = "idle" | "listening" | "thinking" | "speaking";
type AudioPayload = { mimeType: string; data: string };
const GREETING: Message = { role: "model", text: "Good evening, Tanushka. All systems are online. How may I assist you?" };
const VOICE_RULE = "\n[Voice conversation: reply in maximum 15 words, friendly and natural, no markdown, no emojis.]";
const STOP_RE = /\b(stop|goodbye|bye|that'?s all|end conversation)\b/i;
if (typeof window !== "undefined") fetch("/api/chat", { method: "GET" }).catch(() => {});
const PREFERRED_VOICES = ["daniel", "google uk english male", "microsoft ryan", "microsoft george", "arthur", "brian", "google uk english", "en-gb"];
let cachedVoices: SpeechSynthesisVoice[] = [];
function loadVoices() { try { const v = window.speechSynthesis.getVoices(); if (v.length) cachedVoices = v; return cachedVoices; } catch { return cachedVoices; } }
if (typeof window !== "undefined" && "speechSynthesis" in window) { loadVoices(); window.speechSynthesis.onvoiceschanged = () => loadVoices(); }
function pickBritishVoice(): SpeechSynthesisVoice | null {
  const voices = loadVoices(); if (!voices.length) return null;
  const gb = voices.filter((v) => /^en[-_]GB/i.test(v.lang));
  for (const name of PREFERRED_VOICES) { const hit = gb.find((v) => v.name.toLowerCase().includes(name)); if (hit) return hit; }
  const gbMale = gb.find((v) => /male|daniel|arthur|brian|ryan|george|oliver|thomas/i.test(v.name) && !/female/i.test(v.name));
  if (gbMale) return gbMale;
  if (gb.length) return gb[0];
  for (const name of PREFERRED_VOICES) { const hit = voices.find((v) => v.name.toLowerCase().includes(name)); if (hit) return hit; }
  return voices.find((v) => /^en/i.test(v.lang) && /male/i.test(v.name) && !/female/i.test(v.name)) || null;
}
function Reactor({ status, mini = false }: { status: Status; mini?: boolean }) {
  return (<span className={`reactor ${mini ? "reactor-mini" : ""} is-${status}`} aria-hidden="true"><i className="ticks" /><i className="seg seg-outer" /><i className="metal" /><i className="seg seg-inner" /><i className="triangle" /><i className="core" /></span>);
}
export default function Home() {
  const [view, setView] = useState<"reactor" | "chat">("reactor");
  const [messages, setMessages] = useState<Message[]>([GREETING]);
  const [input, setInput] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [notice, setNotice] = useState("");
  const [recording, setRecording] = useState(false);
  const [conversing, setConversing] = useState(false);
  const conversationRef = useRef(false);
  const recognitionRef = useRef<any>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const silenceTimerRef = useRef<any>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const messagesRef = useRef<Message[]>([GREETING]);
  const busyRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement>(null);
  useEffect(() => { try { const s = localStorage.getItem("jarvis-messages"); if (s) { const m = JSON.parse(s); if (Array.isArray(m) && m.length) { setMessages(m); messagesRef.current = m; } } } catch {} }, []);
  useEffect(() => { messagesRef.current = messages; try { localStorage.setItem("jarvis-messages", JSON.stringify(messages.slice(-40))); } catch {} }, [messages]);
  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages, view]);
  useEffect(() => { if ("speechSynthesis" in window) { loadVoices(); window.speechSynthesis.onvoiceschanged = () => loadVoices(); } }, []);
  function afterSpeaking() { setStatus("idle"); if (conversationRef.current) setTimeout(() => { if (conversationRef.current && !busyRef.current) startListening(); }, 450); }
  function speak(text: string) {
    if (!("speechSynthesis" in window)) { afterSpeaking(); return; }
    const clean = text.replace(/[*#`_>\[\]]/g, "").slice(0, 400);
    const utter = () => {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(clean);
      const voice = pickBritishVoice(); if (voice) u.voice = voice;
      u.lang = "en-GB"; u.rate = 0.95; u.pitch = 0.9; u.volume = 1;
      u.onstart = () => setStatus("speaking"); u.onend = afterSpeaking; u.onerror = afterSpeaking;
      window.speechSynthesis.resume(); window.speechSynthesis.speak(u);
    };
    if (loadVoices().length) utter();
    else { let done = false; const go = () => { if (!done) { done = true; utter(); } }; window.speechSynthesis.onvoiceschanged = () => { loadVoices(); go(); }; setTimeout(go, 600); }
  }
  function primeSpeech() { try { if ("speechSynthesis" in window) { loadVoices(); const u = new SpeechSynthesisUtterance(" "); u.volume = 0; u.lang = "en-GB"; const v = pickBritishVoice(); if (v) u.voice = v; window.speechSynthesis.speak(u); } } catch {} }
  function endConversation(message?: string) {
    conversationRef.current = false; setConversing(false);
    try { recognitionRef.current?.stop(); } catch {} recognitionRef.current = null;
    if (silenceTimerRef.current) { clearInterval(silenceTimerRef.current); silenceTimerRef.current = null; }
    try { if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop(); } catch {}
    setRecording(false);
    streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null;
    try { audioCtxRef.current?.close(); } catch {} audioCtxRef.current = null;
    if (message) { setNotice(message); speak(message); } else { try { window.speechSynthesis.cancel(); } catch {} setStatus("idle"); }
  }
  async function send(text: string, spoken = false, audio?: AudioPayload) {
    const display = audio ? "Voice message" : text.trim();
    if (!display || busyRef.current) return;
    busyRef.current = true; setNotice("");
    const history = [...messagesRef.current, { role: "user" as const, text: audio ? "(voice message)" : display }];
    setMessages(history); setStatus("thinking");
    const payloadMessages: any[] = history.slice(-8).map((m) => ({ role: m.role, text: m.text }));
    if (spoken && !audio) payloadMessages[payloadMessages.length - 1].text += VOICE_RULE;
    if (audio) { payloadMessages[payloadMessages.length - 1].text = ""; payloadMessages[payloadMessages.length - 1].audio = audio; }
    try {
      const res = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: payloadMessages, temperature: 0.8, maxTokens: spoken ? 80 : 500, mode: "nova" }) });
      if (!res.ok || !res.body) throw new Error("bad response");
      const reader = res.body.getReader(); const decoder = new TextDecoder();
      let raw = ""; let reply = ""; let transcriptDone = !audio; let earlySpoken = false;
      setMessages([...history, { role: "model", text: "…" }]);
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        raw += decoder.decode(value, { stream: true });
        if (!transcriptDone) { const idx = raw.indexOf("\n"); if (idx < 0) continue; const t = raw.slice(0, idx).replace(/^TRANSCRIPT:\s*/i, "").trim(); transcriptDone = true; if (t) setNotice(t); if (STOP_RE.test(t)) { conversationRef.current = false; setConversing(false); } reply = raw.slice(idx + 1); }
        else reply = audio ? raw.slice(raw.indexOf("\n") + 1) : raw;
        if (reply) setMessages([...history, { role: "model", text: reply }]);
        if (spoken && !earlySpoken && reply.length > 40) { earlySpoken = true; speak(reply); }
      }
      reply = reply.trim() || "No response.";
      setMessages([...history, { role: "model", text: reply }]);
      if (spoken) { setNotice(reply); if (!earlySpoken) speak(reply); } else setStatus("idle");
    } catch {
      const msg = "Connection issue. Please try again in a moment.";
      setMessages([...history, { role: "model", text: msg }]); setNotice(msg);
      if (spoken && conversationRef.current) { setStatus("idle"); setTimeout(() => { if (conversationRef.current) startListening(); }, 800); } else setStatus("idle");
    } finally { busyRef.current = false; }
  }
  function stopRecording() { if (silenceTimerRef.current) { clearInterval(silenceTimerRef.current); silenceTimerRef.current = null; } try { recorderRef.current?.stop(); } catch {} }
  async function startRecording() {
    try {
      let stream = streamRef.current;
      if (!stream || !stream.active || stream.getAudioTracks().every((t) => t.readyState !== "live")) { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); streamRef.current = stream; }
      stream.getAudioTracks().forEach((t) => { t.enabled = true; });
      const mimeType = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg"].find((t) => { try { return MediaRecorder.isTypeSupported(t); } catch { return false; } });
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 64000 } : undefined);
      recorderRef.current = recorder; chunksRef.current = [];
      recorder.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
      recorder.onstop = async () => {
        setRecording(false);
        streamRef.current?.getAudioTracks().forEach((t) => { t.enabled = false; });
        if (!conversationRef.current) { streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null; }
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType || "audio/mp4" });
        if (blob.size < 1000) { if (conversationRef.current) setTimeout(() => startListening(), 300); else { setStatus("idle"); setNotice("I did not hear anything. Tap the reactor and speak close to the mic."); } return; }
        const data = await new Promise<string>((resolve) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(",")[1] || ""); r.readAsDataURL(blob); });
        send("", true, { mimeType: (blob.type || "audio/mp4").split(";")[0], data });
      };
      recorder.start(250); setRecording(true); setStatus("listening");
      try {
        if (!audioCtxRef.current || audioCtxRef.current.state === "closed") { const Ctx = window.AudioContext || (window as any).webkitAudioContext; audioCtxRef.current = new Ctx(); }
        const ctx = audioCtxRef.current; if (ctx.state === "suspended") await ctx.resume();
        const source = ctx.createMediaStreamSource(stream); const analyser = ctx.createAnalyser(); analyser.fftSize = 512; source.connect(analyser);
        const buf = new Uint8Array(analyser.fftSize); let heard = false; let silentSince = 0; const started = Date.now();
        if (silenceTimerRef.current) clearInterval(silenceTimerRef.current);
        silenceTimerRef.current = setInterval(() => {
          analyser.getByteTimeDomainData(buf); let sum = 0; for (const v of buf) { const d = (v - 128) / 128; sum += d * d; }
          const rms = Math.sqrt(sum / buf.length);
          if (rms > 0.02) { heard = true; silentSince = 0; } else if (heard && !silentSince) silentSince = Date.now();
          if ((heard && silentSince && Date.now() - silentSince > 1600) || Date.now() - started > 15000) stopRecording();
        }, 200);
      } catch {}
    } catch { conversationRef.current = false; setConversing(false); setStatus("idle"); setRecording(false); setNotice("Microphone blocked. Allow mic access for this site in your browser settings, then tap the reactor again."); }
  }
  function startListening() {
    if (!conversationRef.current || busyRef.current) return;
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      // @ts-ignore MediaRecorder may be missing on old browsers
      if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined") { startRecording(); return; }
      conversationRef.current = false; setConversing(false); setNotice("Voice input is not supported in this browser. Please use chat instead."); return;
    }
    if (recognitionRef.current) return;
    const rec = new SR(); rec.lang = "en-IN"; rec.interimResults = false; rec.maxAlternatives = 1;
    rec.onstart = () => setStatus("listening");
    rec.onresult = (e: any) => { const t = String(e.results[0][0].transcript || "").trim(); recognitionRef.current = null; setNotice(t); if (STOP_RE.test(t)) { endConversation("Goodbye, Tanushka."); return; } send(t, true); };
    rec.onerror = (e: any) => { recognitionRef.current = null; if (e?.error === "not-allowed" || e?.error === "service-not-allowed") startRecording(); else if (conversationRef.current) setTimeout(() => startListening(), 500); };
    rec.onend = () => { if (recognitionRef.current === rec) { recognitionRef.current = null; if (conversationRef.current && !busyRef.current) setTimeout(() => startListening(), 400); } };
    recognitionRef.current = rec;
    try { rec.start(); } catch { recognitionRef.current = null; startRecording(); }
  }
  function toggleVoice() {
    primeSpeech();
    if (conversationRef.current) { endConversation(); setNotice(""); return; }
    conversationRef.current = true; setConversing(true); setNotice(""); startListening();
  }
  if (view === "chat") {
    return (
      <main className="chat">
        <header className="chat-head">
          <button className="back" onClick={() => setView("reactor")} aria-label="Back">←</button>
          <Reactor status={status} mini /><span>J.A.R.V.I.S.</span>
        </header>
        <div className="thread">
          {messages.map((m, i) => (<div key={i} className={m.role === "user" ? "msg msg-user" : "msg msg-model"}>{m.role === "model" ? <ReactMarkdown>{m.text}</ReactMarkdown> : m.text}</div>))}
          <div ref={chatEndRef} />
        </div>
        <form className="composer" onSubmit={(e) => { e.preventDefault(); const t = input; setInput(""); send(t); }}>
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask JARVIS…" />
          <button type="button" className="mic" onClick={toggleVoice} aria-label="Voice conversation">🎙</button>
          <button type="submit" className="send">Send</button>
        </form>
      </main>
    );
  }
  return (
    <main className="landing">
      <button className="chat-link" onClick={() => setView("chat")}>CHAT</button>
      <button className="reactor-btn" onClick={toggleVoice} aria-label="Tap to talk to JARVIS"><Reactor status={status} /></button>
      <h1>J.A.R.V.I.S.</h1>
      <p className="credit">Built by Tanushka Kamle</p>
      {(status !== "idle" || notice || conversing) && <p className="status">{status === "listening" ? "LISTENING" : status === "thinking" ? "THINKING" : status === "speaking" ? "SPEAKING" : notice}</p>}
    </main>
  );
}
