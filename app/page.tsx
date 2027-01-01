"use client";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";

type Message = { role: "user" | "model"; text: string };
type Status = "idle" | "listening" | "thinking" | "speaking" | "blocked" | "retry";
type Line = { who: "YOU" | "J.A.R.V.I.S."; text: string };
const GREETING: Message = { role: "model", text: "At your service." };
const VOICE_RULE = "\n[Voice conversation: answer in ONE short sentence, maximum 15 words. No lists, no preamble.]";
if(typeof window!=="undefined")fetch("/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({messages:[{role:"user",text:"hi"}],mode:"nova",model:"gemini-3.5-flash-lite",temperature:0.2,maxTokens:1})}).catch(()=>{});

function Reactor({ status, mini = false }: { status: Status; mini?: boolean }) {
  return (
    <span className={`reactor ${mini ? "reactor-mini" : ""} is-${status}`} aria-hidden="true">
      <i className="ticks" /><i className="seg seg-outer" /><i className="metal" />
      <i className="seg seg-inner" /><i className="triangle" /><i className="core" />
    </span>
  );
}

export default function Home() {
  const [view, setView] = useState<"reactor" | "chat">("reactor");
  const [messages, setMessages] = useState<Message[]>([GREETING]);
  const [input, setInput] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [log, setLog] = useState<Line[]>([]);
  const [live, setLive] = useState("");
  const recRef = useRef<any>(null);
  const voiceRef = useRef(false);
  const busyRef = useRef(false);
  const viewRef = useRef(view);
  const messagesRef = useRef(messages);
  const scrollRef = useRef<HTMLDivElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  viewRef.current = view;
  messagesRef.current = messages;

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("jarvis-thread") || "[]") as Message[];
      if (saved.length) setMessages(saved.slice(-40));
    } catch {}
    if ("speechSynthesis" in window) window.speechSynthesis.getVoices();
  }, []);
  useEffect(() => { localStorage.setItem("jarvis-thread", JSON.stringify(messages.slice(-40))); }, [messages]);
  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [messages, view]);
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" }); }, [log, live]);

  function pickVoice(): SpeechSynthesisVoice | null {
    const voices = window.speechSynthesis.getVoices();
    return voices.find((v) => /daniel|george|ryan|arthur|brian/i.test(v.name) && /en[-_]GB/i.test(v.lang))
      || voices.find((v) => /en[-_]GB/i.test(v.lang) && /male/i.test(v.name))
      || voices.find((v) => /en[-_]GB/i.test(v.lang))
      || voices.find((v) => /^en/i.test(v.lang)) || null;
  }
  function speak(text: string) {
    const clean = text.replace(/[*#`_>\[\]()]/g, "").trim();
    if (!clean || !("speechSynthesis" in window)) { setStatus("idle"); restart(); return; }
    const run = () => {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(clean.slice(0, 300));
      u.voice = pickVoice(); u.lang = "en-GB"; u.rate = 1.02; u.pitch = 0.82;
      let done = false;
      const finish = () => { if (done) return; done = true; setStatus("idle"); restart(); };
      u.onstart = () => setStatus("speaking");
      u.onend = finish; u.onerror = finish;
      window.speechSynthesis.speak(u);
      window.setTimeout(() => { if (!window.speechSynthesis.speaking) finish(); }, 12000);
    };
    if (window.speechSynthesis.getVoices().length) run();
    else { window.speechSynthesis.onvoiceschanged = () => run(); window.setTimeout(run,0); }
  }
  function restart() {
    if (voiceRef.current && viewRef.current === "reactor" && !busyRef.current)
      window.setTimeout(() => { if (voiceRef.current && !busyRef.current && !recRef.current) listen(); }, 0);
  }

  async function send(raw: string, spoken: boolean) {
    const text = raw.trim();
    if (!text || busyRef.current) return;
    busyRef.current = true; setStatus("thinking"); setInput(""); setLive("");
    const history: Message[] = [...messagesRef.current, { role: "user", text }];
    setMessages([...history, { role: "model", text: "" }]);
    if (spoken) setLog((p) => [...p.slice(-5), { who: "YOU", text }, { who: "J.A.R.V.I.S.", text: "…" }]);
    const apiMessages = history.map((m, i) => i === history.length - 1 && spoken ? { ...m, text: m.text + VOICE_RULE } : m);
    let reply = "";
    let early = false;
    try {
      const res = await fetch("/api/chat", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: apiMessages.slice(-12), mode: "nova", model: "gemini-3.5-flash-lite", temperature: spoken?0.2:0.7,maxTokens:spoken?60:800 }),
      });
      if (!res.ok || !res.body) throw new Error("failed");
      const reader = res.body.getReader(); const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        reply += decoder.decode(value, { stream: true });
        const snap = reply;
        setMessages([...history, { role: "model", text: snap }]);
        if (spoken) setLog((p) => [...p.slice(0, -1), { who: "J.A.R.V.I.S.", text: snap }]);if(spoken&&!early&&/[.!?]/.test(reply)){early=true;speak(reply);}
      }
      if (!reply.trim()) reply = "Pardon, please repeat that.";
    } catch { reply = "Connection issue, please retry."; }
    if (spoken&&!early) {
      const first = reply.split(/(?<=[.!?])\s/)[0].trim();
      reply = first.split(/\s+/).slice(0, 18).join(" ");
      setLog((p) => [...p.slice(0, -1), { who: "J.A.R.V.I.S.", text: reply }]);
    }
    setMessages([...history, { role: "model", text: reply }]);
    busyRef.current = false;
    if (spoken) speak(reply); else setStatus("idle");
  }

  function listen() {
    if (recRef.current || busyRef.current) return;
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Ctor) { voiceRef.current = false; setStatus("blocked"); return; }
    const rec = new Ctor(); recRef.current = rec;
    rec.lang = "en-GB"; rec.interimResults = true; rec.continuous = true; rec.maxAlternatives = 1;
    let best = ""; let submitted = false; let silence: number | undefined;
    const submit = () => {
      if (submitted) return;
      const said = best.replace(/^(hey\s+)?jarvis[,\s]*/i, "").trim();
      if (!said) return;
      submitted = true; window.clearTimeout(silence);
      try { rec.stop(); } catch {}
      setLive("");
      if (/^(stop|goodbye|bye|that is all|that's all)$/i.test(said)) { voiceRef.current = false; setStatus("idle"); return; }
      void send(said, true);
    };
    rec.onstart = () => setStatus("listening");
    rec.onresult = (e: any) => {
      let finalText = ""; let interim = "";
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0]?.transcript || ""; else interim += r[0]?.transcript || "";
      }
      best = (finalText || interim).trim();
      if (best) setLive(best);
      window.clearTimeout(silence);
      silence = window.setTimeout(submit, finalText ? 120 :650);
    };
    rec.onerror = (e: any) => {
      if (e?.error === "not-allowed" || e?.error === "service-not-allowed") { voiceRef.current = false; setStatus("blocked"); }
      else if (e?.error === "no-speech") setStatus("retry");
    };
    rec.onend = () => {
      recRef.current = null; window.clearTimeout(silence);
      if (!submitted && best.trim()) { submit(); return; }
      if (!busyRef.current && voiceRef.current && viewRef.current === "reactor") restart();
      else if (!busyRef.current) setStatus((s) => (s === "listening" ? "idle" : s));
    };
    try { rec.start(); } catch { recRef.current = null; setStatus("retry"); restart(); }
  }

  function tapReactor() {
    if (voiceRef.current || status === "listening" || status === "speaking") {
      voiceRef.current = false; try { recRef.current?.stop(); } catch {}
      window.speechSynthesis?.cancel(); setStatus("idle"); setLive(""); return;
    }
    voiceRef.current = true; listen();
  }
  function openChat() { voiceRef.current = false; try { recRef.current?.stop(); } catch {} setStatus("idle"); setView("chat"); }
  function micInChat() { voiceRef.current = true; listen(); }
  const statusText = status === "listening" ? "LISTENING" : status === "speaking" ? "SPEAKING" : status === "thinking" ? "THINKING" : status === "blocked" ? "MIC BLOCKED" : status === "retry" ? "TAP TO RETRY" : "\u00a0";

  if (view === "reactor") return (
    <main className="landing">
      <button className="reactor-btn" onClick={tapReactor} aria-label="Talk to J.A.R.V.I.S.">
        <Reactor status={status} />
      </button>
      <h1>J.A.R.V.I.S.</h1>
      <p className="credit">Built by Tanushka Kamle</p>
      <p className="status" aria-live="polite">{statusText}</p>
      {(log.length > 0 || live) && (
        <div className="transcript" ref={logRef} aria-live="polite">
          {log.map((l, i) => <p key={i}><span>{l.who}:</span> {l.text}</p>)}
          {live && <p className="live"><span>YOU:</span> {live}</p>}
        </div>
      )}
      <button className="chat-link" onClick={openChat}>CHAT</button>
    </main>
  );

  return (
    <main className="chat">
      <header>
        <button className="back" onClick={() => { voiceRef.current = false; setView("reactor"); }} aria-label="Back to reactor">←</button>
        <Reactor status={status} mini />
        <span>J.A.R.V.I.S.</span>
      </header>
      <div className="messages" ref={scrollRef}>
        <div className="thread">
          {messages.map((m, i) => (
            <article key={i} className={`msg ${m.role}`}>
              {m.text ? <div className="md"><ReactMarkdown>{m.text}</ReactMarkdown></div> : <span className="dots"><i /><i /><i /></span>}
            </article>
          ))}
        </div>
      </div>
      <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(input, false); }}>
        <button type="button" className={`mic ${status === "listening" ? "on" : ""}`} onClick={micInChat} aria-label="Voice input">MIC</button>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask J.A.R.V.I.S." aria-label="Message" autoComplete="off" />
        <button className="send" disabled={!input.trim() || status === "thinking"} aria-label="Send">↑</button>
      </form>
    </main>
  );
}
