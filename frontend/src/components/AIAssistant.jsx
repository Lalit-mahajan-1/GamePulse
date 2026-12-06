import { useCallback, useEffect, useRef, useState } from "react";
import { Sparkles, X, ArrowUp, Square, RotateCcw, BadgeCheck, Info, ChevronDown, ArrowUpRight, BookOpenCheck, MessageCircleQuestion } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { streamChat } from "../api";
import { SPORTS, GENERIC_ASKS } from "../theme";

const TYPE = {
  rule: "Rule",
  concept: "Term",
  position: "Position",
  topic: "Lesson",
  document: "Sport data",
  commentary: "Match commentary",
  match_event: "Match event",
  tactic: "Tactical analysis",
  timestamp_context: "Recent video context",
};

/* ---------- tiny markdown renderer (bold, code, lists, [n] citations) ---------- */
function Inline({ text }) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[\d+\])/g).map((p, i) => {
    if (p.startsWith("**")) return <strong key={i} className="font-bold text-slate-900">{p.slice(2, -2)}</strong>;
    if (p.startsWith("`")) return <code key={i} className="px-1.5 py-0.5 rounded bg-slate-100 text-[12px] font-mono-num">{p.slice(1, -1)}</code>;
    if (/^\[\d+\]$/.test(p)) return <sup key={i} className="mx-0.5 px-1 rounded bg-slate-900 text-white text-[9px] font-black">{p.slice(1, -1)}</sup>;
    return p;
  });
}

function Markdown({ text }) {
  const blocks = [];
  let list = null;
  const flush = () => { if (list) { blocks.push(list); list = null; } };
  text.split("\n").forEach((line) => {
    const ul = /^\s*[-*•]\s+(.*)/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)/.exec(line);
    if (ul || ol) {
      const kind = ul ? "ul" : "ol";
      if (!list || list.kind !== kind) { flush(); list = { kind, items: [] }; }
      list.items.push((ul || ol)[1]);
    } else {
      flush();
      if (line.trim()) blocks.push({ kind: "p", text: line.replace(/^#+\s*/, "") });
    }
  });
  flush();
  return (
    <div className="space-y-2.5 text-[14px] leading-relaxed text-slate-700">
      {blocks.map((b, i) =>
        b.kind === "p" ? <p key={i}><Inline text={b.text} /></p> :
        b.kind === "ul" ? <ul key={i} className="space-y-1.5 pl-1">{b.items.map((it, j) => <li key={j} className="flex gap-2"><span className="mt-2 w-1 h-1 rounded-full bg-slate-400 shrink-0" /><span><Inline text={it} /></span></li>)}</ul> :
        <ol key={i} className="space-y-1.5">{b.items.map((it, j) => <li key={j} className="flex gap-2"><span className="font-black text-slate-400 w-4 shrink-0">{j + 1}.</span><span><Inline text={it} /></span></li>)}</ol>
      )}
    </div>
  );
}

function Sources({ sources }) {
  const [open, setOpen] = useState(false);
  if (!sources?.length) return null;
  return (
    <div className="mt-3">
      <button onClick={() => setOpen(!open)} className="flex items-center gap-1 text-[11px] font-bold text-slate-400 hover:text-slate-700 transition">
        <ChevronDown size={13} className={`transition ${open ? "rotate-180" : ""}`} /> {sources.length} sources
      </button>
      {open && (
        <div className="mt-2 space-y-1.5 animate-fade-up">
          {sources.map((s) => (
            <div key={s.n} className="flex items-start gap-2 text-[12px] bg-slate-50 rounded-xl px-3 py-2">
              <span className="px-1.5 rounded bg-rose-800 text-white text-[9px] font-black mt-0.5">{s.n}</span>
              <div className="min-w-0 flex-1">
                <p className="font-bold text-slate-800 truncate">{s.title}</p>
                <p className="text-slate-400 truncate">{TYPE[s.type]} · {s.source}</p>
              </div>
              {s.verified
                ? <span title="Verified against the official source" className="text-emerald-600"><BadgeCheck size={15} /></span>
                : <span title="Not yet verified against the official source" className="text-amber-500"><Info size={15} /></span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Avatar() {
  return (
    <div className="w-8 h-8 shrink-0 rounded-xl bg-gradient-to-br from-rose-800 to-red-500 grid place-items-center text-white shadow shadow-rose-800/25">
      <BookOpenCheck size={15} />
    </div>
  );
}

export default function AIAssistant({
  context,
  embedded = false,
  active = true,
  onOpen,
  onClose,
  videoRef,
  showLauncher = true,
}) {
  const [open, setOpen] = useState(false);
  const panelOpen = embedded ? active : open;
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const abortRef = useRef(null);
  const endRef = useRef(null);
  const inputRef = useRef(null);
  const messagesRef = useRef(messages);
  const sendRef = useRef(() => {});
  useEffect(() => { messagesRef.current = messages; }, [messages]);

  const sport = context?.sport && SPORTS[context.sport];
  const asks = sport ? sport.asks : GENERIC_ASKS;

  const send = useCallback(async (text) => {
    const q = (text ?? "").trim();
    if (!q || busy) return;

    const history = [...messagesRef.current.filter((m) => m.content && !m.error), { role: "user", content: q }]
      .map(({ role, content }) => ({ role, content }));

    setMessages((p) => [...p, { role: "user", content: q }, { role: "assistant", content: "", sources: [], streaming: true }]);
    setInput("");
    if (inputRef.current) inputRef.current.style.height = "auto";
    setBusy(true);
    const requestContext = { ...context };
    const videoTime = videoRef?.current?.currentTime;
    if (Number.isFinite(videoTime)) requestContext.video_time_seconds = videoTime;

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const patch = (fn) => setMessages((p) => { const c = [...p]; c[c.length - 1] = fn(c[c.length - 1]); return c; });

    try {
      await streamChat({
        messages: history, context: requestContext, signal: ctrl.signal,
        onSources: (s) => patch((m) => ({ ...m, sources: s })),
        onToken: (t) => patch((m) => ({ ...m, content: m.content + t })),
        onError: (e) => patch((m) => ({ ...m, error: e })),
      });
    } catch (e) {
      if (e.name !== "AbortError") patch((m) => ({ ...m, error: "Couldn't reach the GamePulse server." }));
    }
    patch((m) => ({ ...m, streaming: false }));
    setBusy(false);
  }, [busy, context, videoRef]);
  useEffect(() => { sendRef.current = send; }, [send]);

  const stop = () => abortRef.current?.abort();
  const reset = () => { stop(); setMessages([]); setBusy(false); };

  // Global hooks: open coach or pass it a question from elsewhere in the app.
  useEffect(() => {
    const onAsk = (e) => {
      if (embedded) onOpen?.();
      else setOpen(true);
      if (e.detail?.question) sendRef.current(e.detail.question);
    };
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (embedded) (panelOpen ? onClose : onOpen)?.();
        else setOpen((o) => !o);
      }
      if (e.key === "Escape") {
        if (embedded && panelOpen) onClose?.();
        else setOpen(false);
      }
    };
    window.addEventListener("gp:ask", onAsk);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("gp:ask", onAsk); window.removeEventListener("keydown", onKey); };
  }, [embedded, onClose, onOpen, panelOpen]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages]);
  useEffect(() => { if (panelOpen) setTimeout(() => inputRef.current?.focus(), 300); }, [panelOpen]);

  const SportIcon = sport?.icon;

  return (
    <>
      {/* slide-out launcher: sits on the right edge of every screen */}
      {!embedded && showLauncher && <motion.button
        onClick={() => setOpen(true)}
        aria-label="Open GamePulse Coach"
        title="Ask GamePulse Coach"
        initial={{ scale: 0.8, opacity: 0 }}
        animate={{ scale: open ? 0.8 : 1, opacity: open ? 0 : 1 }}
        whileHover={{ scale: 1.06, y: -2 }}
        whileTap={{ scale: 0.94 }}
        transition={{ type: "spring", stiffness: 360, damping: 24 }}
        style={{ pointerEvents: open ? "none" : "auto" }}
        className="fixed right-5 sm:right-8 bottom-5 sm:bottom-8 z-[60] grid h-16 w-16 place-items-center rounded-full bg-gradient-to-br from-rose-800 via-red-700 to-rose-500 text-white shadow-[0_14px_36px_-10px_rgba(159,18,57,0.75)] ring-1 ring-white/45 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rose-300"
      >
        <span className="absolute inset-1 rounded-full border border-white/20" />
        <MessageCircleQuestion size={25} strokeWidth={1.8} />
        <span className="absolute right-1 top-1 h-3 w-3 rounded-full border-2 border-rose-800 bg-emerald-400" />
        <span className="sr-only">Ask Coach</span>
      </motion.button>}

      <AnimatePresence>
        {!embedded && open && <motion.div
          key="coach-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-40 bg-slate-950/35 backdrop-blur-[3px]"
        />}
      </AnimatePresence>

      <motion.aside
        aria-hidden={!panelOpen}
        initial={false}
        animate={embedded ? { x: 0, opacity: panelOpen ? 1 : 0 } : { x: open ? 0 : "100%" }}
        transition={{ type: "spring", stiffness: 320, damping: 34, mass: 0.8 }}
        style={{ pointerEvents: panelOpen ? "auto" : "none" }}
        className={embedded
          ? `${panelOpen ? "relative flex" : "hidden"} min-h-[440px] w-full flex-col overflow-hidden rounded-2xl border border-rose-100 bg-[#fffdfc] shadow-sm sm:min-h-[520px] lg:min-h-[min(68vh,680px)]`
          : "fixed top-0 right-0 z-50 flex h-full w-full flex-col border-l border-rose-100 bg-[#fffdfc]/95 shadow-2xl backdrop-blur-2xl sm:w-[440px]"}
      >
        {/* header */}
        <div className="px-5 pt-5 pb-4 border-b border-rose-100/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-rose-800 to-red-500 grid place-items-center text-white shadow-lg shadow-rose-800/25"><BookOpenCheck size={19} /></div>
            <div className="flex-1 leading-tight">
              <p className="font-black text-[15px]">GamePulse Coach</p>
              <p className="text-xs text-slate-400">Grounded in the rules library</p>
            </div>
            <button onClick={reset} title="New chat" className="w-9 h-9 rounded-xl hover:bg-rose-50 grid place-items-center text-slate-500 hover:text-rose-800 transition"><RotateCcw size={15} /></button>
            <button onClick={() => embedded ? onClose?.() : setOpen(false)} title="Close" className="w-9 h-9 rounded-xl hover:bg-rose-50 grid place-items-center text-slate-500 hover:text-rose-800 transition"><X size={17} /></button>
          </div>
          <div className="mt-3 flex items-center gap-2 text-[11px] font-bold text-slate-500">
            <span className="flex items-center gap-1.5 bg-slate-100 rounded-full px-2.5 py-1">
              {SportIcon ? <SportIcon size={12} /> : <Sparkles size={12} />} {sport ? sport.name : "All sports"}
            </span>
            {context?.stream_title && <span className="truncate bg-slate-100 rounded-full px-2.5 py-1 max-w-[220px]">{context.stream_title}</span>}
          </div>
        </div>

        {/* messages */}
          <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
          {messages.length === 0 && (
            <div className="animate-fade-up">
              <h2 className="text-2xl font-black leading-tight">What do you want<br />to understand?</h2>
              <p className="mt-2 text-sm text-slate-500">Ask about rules, positions or terms. I explain like you've never watched the game.</p>
              <div className="mt-6 space-y-2">
                {asks.map((s) => (
              <button key={s} onClick={() => send(s)} className="group w-full flex items-center justify-between text-left text-sm font-semibold px-4 py-3 rounded-2xl bg-white ring-1 ring-rose-100 hover:bg-rose-800 hover:text-white hover:ring-rose-800 transition">
                    {s} <ArrowUpRight size={16} className="text-rose-300 group-hover:text-white shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m, i) =>
            m.role === "user" ? (
              <div key={i} className="flex justify-end animate-fade-up">
                <p className="bg-gradient-to-br from-rose-800 to-red-700 text-white text-sm px-4 py-2.5 rounded-2xl rounded-br-md max-w-[85%] whitespace-pre-wrap shadow-sm shadow-rose-900/10">{m.content}</p>
              </div>
            ) : (
              <div key={i} className="flex gap-3 animate-fade-up">
                <Avatar />
                <div className="min-w-0 flex-1">
                  {m.content ? <Markdown text={m.content} /> : !m.error && (
                    <div className="flex gap-1 py-2">{[0, 1, 2].map((d) => <span key={d} className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-bounce" style={{ animationDelay: `${d * 120}ms` }} />)}</div>
                  )}
                  {m.streaming && m.content && <span className="inline-block w-1.5 h-4 -mb-0.5 ml-0.5 bg-rose-700 animate-pulse rounded-sm" />}
                  {m.error && <p className="text-sm text-rose-600 bg-rose-50 rounded-xl px-3 py-2 mt-1">{m.error}</p>}
                  {!m.streaming && <Sources sources={m.sources} />}
                </div>
              </div>
            )
          )}
          <div ref={endRef} />
        </div>

        {/* composer */}
        <div className="p-4 border-t border-slate-100">
          <div className="flex items-end gap-2 rounded-2xl bg-white ring-1 ring-rose-100 focus-within:ring-2 focus-within:ring-rose-500 transition p-2 shadow-sm">
            <textarea
              ref={inputRef}
              rows={1}
              value={input}
              onChange={(e) => { setInput(e.target.value); e.target.style.height = "auto"; e.target.style.height = Math.min(e.target.scrollHeight, 120) + "px"; }}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }}
              placeholder="Ask anything about the game..."
              className="flex-1 resize-none bg-transparent outline-none text-sm px-2 py-1.5 max-h-[120px]"
            />
            {busy ? (
              <button onClick={stop} title="Stop" className="w-9 h-9 rounded-xl bg-rose-800 text-white grid place-items-center"><Square size={13} fill="currentColor" /></button>
            ) : (
              <button onClick={() => send(input)} disabled={!input.trim()} title="Send" className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-800 to-red-600 text-white grid place-items-center disabled:opacity-30 transition"><ArrowUp size={17} /></button>
            )}
          </div>
          <p className="mt-2 text-center text-[10px] text-slate-400">AI can make mistakes. Check important rules with the official source.</p>
        </div>
      </motion.aside>
    </>
  );
}
