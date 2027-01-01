"use client";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";

type Message = { role: "user" | "model"; text: string };
type Status = "idle" | "listening" | "thinking" | "speaking" | "blocked";
const GREETING: Message = { role: "model", text: "At your service." };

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
  const recRef = useRef<any>(null);
  const voiceRef = useRef(false);
  const busyRef = useRef(false);
  const viewRef = useRef(view);
  const messagesRef = useRef(messages);
  const scrollRef = useRef<HTMLDivElement>(null);
  viewRef.current = view;
  messagesRef.current = messages;

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("jarvis-thread") || "[]") as Message[];
      if (saved.length) setMessages(saved.slice(-40));
    } catch {}
  }, []);
  useEffect(() => { localStorage.setItem("jarvis-thread", JSON.stringify(messages.slice(-40))); }, [messages]);
  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [messages, view]);

  function speak(text: string) {
    if (!("speechSynthesis" in window)) { setStatus("idle"); if (voiceRef.current) listen(); return; }
    const clean = text.replace(/[*#`_>\[\]()]/g, "").slice(0, 900).trim();
    if (!clean) { setStatus("idle"); return; }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(clean);
    const voices = window.speechSynthesis.getVoices();
    u.voice = voices.find((v) => /daniel|george|ryan|arthur|brian/i.test(v.name) && /en[-_]GB/i.test(v.lang))
      || voices.find((v) => /en[-_]GB/i.test(v.lang)) || voices.find((v) => /^en/i.test(v.lang)) || null;
    u.lang = "en-GB"; u.rate = 0.96; u.pitch = 0.82;
    u.onstart = () => setStatus("speaking");
    u.onend = u.onerror = () => { setStatus("idle"); if (voiceRef.current && viewRef.current === "reactor") window.setTimeout(listen, 300); };
    window.speechSynthesis.speak(u);
  }

  async function send(raw: string, spoken: boolean) {
    const text = raw.trim();
    if (!text || busyRef.current) return;
    busyRef.current = true; setStatus("thinking"); setInput("");
    const history: Message[] = [...messagesRef.current, { role: "user", text }];
    setMessages([...history, { role: "model", text: "" }]);
    let reply = "";
    try {
      const res = await fetch("/api/chat", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history, mode: "nova", model: "gemini-3.5-flash-lite", temperature: 0.8 }),
      });
      if (!res.ok || !res.body) throw new Error("failed");
      const reader = res.body.getReader(); const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read(); if (done) break;
        reply += decoder.decode(value, { stream: true });
        setMessages([...history, { role: "model", text: reply }]);
      }
      if (!reply.trim()) reply = "I could not generate a response. Please try again.";
    } catch { reply = "Connection interrupted. Please try again."; }
    setMessages([...history, { role: "model", text: reply }]);
    busyRef.current = false;
    if (spoken) speak(reply); else setStatus("idle");
  }

  function listen() {
    if (recRef.current || busyRef.current) return;
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Ctor) { setStatus("blocked"); return; }
    const rec = new Ctor(); recRef.current = rec;
    rec.lang = "en-GB"; rec.interimResults = false; rec.continuous = false;
    rec.onstart = () => setStatus("listening");
    rec.onresult = (e: any) => {
      let said = (e.results?.[0]?.[0]?.transcript || "").trim();
      said = said.replace(/^(hey\s+)?jarvis[,\s]*/i, "").trim();
      if (/^(stop|goodbye|bye|that is all)$/i.test(said)) { voiceRef.current = false; setStatus("idle"); return; }
      if (said) void send(said, true);
    };
    rec.onerror = (e: any) => {
      if (e?.error === "not-allowed" || e?.error === "service-not-allowed") { voiceRef.current = false; setStatus("blocked"); }
    };
    rec.onend = () => {
      recRef.current = null;
      if (!busyRef.current) setStatus((s) => (s === "listening" ? "idle" : s));
      if (voiceRef.current && viewRef.current === "reactor" && !busyRef.current && !window.speechSynthesis?.speaking)
        window.setTimeout(() => { if (voiceRef.current && !busyRef.current) listen(); }, 600);
    };
    try { rec.start(); } catch { recRef.current = null; }
  }

  function tapReactor() {
    if (voiceRef.current || status === "listening" || status === "speaking") {
      voiceRef.current = false; recRef.current?.stop(); window.speechSynthesis?.cancel(); setStatus("idle"); return;
    }
    voiceRef.current = true; listen();
  }
  function openChat() { voiceRef.current = false; recRef.current?.stop(); setStatus("idle"); setView("chat"); }
  function micInChat() { voiceRef.current = false; listen(); }

  if (view === "reactor") return (
    <main className="landing">
      <button className="reactor-btn" onClick={tapReactor} aria-label="Talk to J.A.R.V.I.S.">
        <Reactor status={status} />
      </button>
      <h1>J.A.R.V.I.S.</h1>
      <p className="credit">Built by Tanushka Kamle</p>
      <p className="status" aria-live="polite">
        {status === "listening" ? "LISTENING" : status === "speaking" ? "SPEAKING" : status === "thinking" ? "THINKING" : status === "blocked" ? "MIC BLOCKED" : "\u00a0"}
      </p>
      <button className="chat-link" onClick={openChat}>CHAT</button>
    </main>
  );

  return (
    <main className="chat">
      <header>
        <button className="back" onClick={() => setView("reactor")} aria-label="Back to reactor">←</button>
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
