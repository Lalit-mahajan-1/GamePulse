import { useCallback, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  AudioLines,
  BookOpen,
  BookOpenCheck,
  Layers,
  PanelRightClose,
  PanelRightOpen,
  ScrollText,
  Target,
} from "lucide-react";
import TacticalDashboard from "./TacticalDashboard";
import { LearnHubPanel } from "./LearnHub";
import { toSlug } from "../api";
import { useLiveCommentary } from "../useLiveCommentary";
import LiveVideo from "./LiveVideo";
import AIAssistant from "./AIAssistant";

const MODES = [
  { id: "beginner", label: "Beginner", description: "Clear explanations of the play" },
  { id: "tactical", label: "Tactical", description: "Deeper strategy and analysis" },
];

export default function LivePlayer({ stream, splitView = false, onSplitViewChange = () => {}, activeFeature = "commentary", onFeatureChange = () => {} }) {
  const slug = toSlug(stream.category);
  const [commentaryEnabled, setCommentaryEnabled] = useState(false);
  const [learnSelection, setLearnSelection] = useState({ streamSlug: slug, sport: slug });
  const learnSport = learnSelection.streamSlug === slug ? learnSelection.sport : slug;
  const setLearnSport = (sport) => setLearnSelection({ streamSlug: slug, sport });
  const [broadcastMuted, setBroadcastMuted] = useState(false);
  const [mode, setMode] = useState("beginner");
  const openCoach = useCallback(() => onFeatureChange("coach"), [onFeatureChange]);
  const closeCoach = useCallback(() => onFeatureChange("commentary"), [onFeatureChange]);
  const videoRef = useRef(null);
  const bindVideoRef = useCallback((node) => { videoRef.current = node; }, []);
  const {
    status,
    error,
    audioRootRef,
    audioBlocked,
    audioTrackPresent,
    speaking,
    activeWordIndex,
    transcript,
    enableAudio,
  } = useLiveCommentary({ enabled: commentaryEnabled, sport: slug, mode, videoRef });

  const statusLabel = {
    off: "Original broadcast audio",
    connecting: "Connecting to live commentary…",
    connected: error || (audioTrackPresent ? "Voice channel ready; commentary plays at match moments" : "Connected; waiting for AI audio track"),
    error: error || "Commentary connection failed",
  }[status];

  const splitViewButton = (enabled) => (
    <button
      type="button"
      onClick={() => onSplitViewChange(!enabled)}
      aria-label={enabled ? "Exit split view" : "Expand video to split view"}
      title={enabled ? "Exit split view" : "Expand video to split view"}
      className="absolute bottom-4 right-4 z-30 grid h-11 w-11 place-items-center rounded-full bg-slate-950/75 text-white shadow-lg ring-1 ring-white/20 backdrop-blur transition hover:bg-rose-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
    >
      {enabled ? <PanelRightClose size={19} /> : <PanelRightOpen size={19} />}
    </button>
  );

  const featurePanel = (
    <div className="space-y-3">
      <div role="tablist" aria-label="Match features" className="grid grid-cols-3 gap-2">
        {[
          ["commentary", "AI commentary", AudioLines],
          ["tactics", "Tactical visuals", Layers],
          ["roadmap", "Beginner roadmap", BookOpenCheck],
        ].map(([id, title, Icon]) => (
          <button key={id} type="button" role="tab" aria-selected={activeFeature === id} onClick={() => onFeatureChange(id)}
            className={`flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-2xl border px-1.5 py-2 text-center transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rose-200 sm:min-h-[4.5rem] sm:flex-row sm:gap-2 sm:px-3 sm:text-left ${activeFeature === id ? "border-rose-200 bg-rose-50 text-rose-900 shadow-sm" : "border-slate-200 bg-white text-slate-600 hover:border-rose-200 hover:bg-rose-50/50"}`}>
            <Icon size={17} className="shrink-0 text-rose-700" />
            <span className="text-[10px] font-extrabold leading-tight sm:text-xs">{title}</span>
          </button>
        ))}
      </div>

      {activeFeature === "commentary" && <section role="tabpanel" className="rounded-2xl border border-rose-100 bg-white p-3 shadow-sm sm:p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-rose-100 text-rose-800"><AudioLines size={17} /></span>
            <div className="min-w-0">
              <h2 className="text-sm font-black text-slate-900">AI commentary</h2>
              <p className={`mt-0.5 text-[11px] leading-snug ${status === "error" || error ? "text-rose-700" : status === "connected" && audioTrackPresent ? "text-emerald-700" : "text-slate-500"}`}>{statusLabel}</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={commentaryEnabled}
            aria-label="Toggle AI commentary"
            onClick={() => setCommentaryEnabled((enabled) => !enabled)}
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rose-200 ${commentaryEnabled ? "bg-rose-700" : "bg-slate-300"}`}
          >
            <motion.span layout className={`absolute top-1 grid h-5 w-5 place-items-center rounded-full bg-white shadow ${commentaryEnabled ? "left-6" : "left-1"}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${commentaryEnabled ? "bg-rose-600" : "bg-slate-400"}`} />
            </motion.span>
          </button>
        </div>

        {commentaryEnabled && (
          <>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {MODES.map((option) => {
                const selected = mode === option.id;
                const Icon = option.id === "beginner" ? BookOpen : Target;
                return (
                  <button key={option.id} type="button" onClick={() => setMode(option.id)} aria-pressed={selected}
                    className={`flex min-w-0 items-center gap-2 rounded-xl p-2.5 text-left ring-1 transition ${selected ? "bg-rose-50 text-rose-900 ring-rose-200" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"}`}>
                    <Icon size={15} className={`shrink-0 ${selected ? "text-rose-700" : "text-slate-400"}`} />
                    <span className="text-xs font-extrabold">{option.label}</span>
                  </button>
                );
              })}
            </div>
            {audioBlocked && status === "connected" && (
              <button type="button" onClick={enableAudio} className="mt-2 w-full rounded-xl bg-rose-800 px-3 py-2 text-xs font-bold text-white transition hover:bg-rose-900">Tap to enable AI audio</button>
            )}
            <section className="mt-3 rounded-xl bg-slate-50 p-3" aria-live="polite">
              <div className="mb-2 flex items-center gap-2 text-xs font-extrabold text-slate-700"><ScrollText size={15} className="text-rose-700" /> Commentary transcript</div>
              {transcript.length ? (
                <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                  {transcript.map((line, lineIndex) => ({ line, lineIndex })).reverse().map(({ line, lineIndex }) => {
                    let wordIndex = 0;
                    return (
                      <p key={`${line.receivedAt}-${lineIndex}`} className="rounded-lg bg-white p-2.5 text-xs leading-relaxed text-slate-700 shadow-sm">
                        {line.text.split(/(\s+)/).map((part, partIndex) => {
                          if (!part.trim()) return part;
                          const currentWordIndex = wordIndex++;
                          const isActive = lineIndex === transcript.length - 1 && activeWordIndex === currentWordIndex;
                          return <span key={partIndex} className={isActive ? "rounded bg-amber-200 px-0.5 text-rose-900 ring-1 ring-amber-300/70 transition-colors" : "transition-colors"}>{part}</span>;
                        })}
                      </p>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs leading-relaxed text-slate-500">Commentary text will appear here as the AI speaks.</p>
              )}
            </section>
          </>
        )}
      </section>}

      {activeFeature === "tactics" && <section role="tabpanel" className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
        <div className="mb-2 flex items-center gap-2 text-sm font-black text-slate-900"><Layers size={17} className="text-rose-700" /> Tactical visuals</div>
        <p className="mb-3 text-[11px] text-slate-500">Live map, analysis and match metrics</p>
        <TacticalDashboard sport={slug} streamId={stream.id} videoRef={videoRef} compact />
      </section>}

      {activeFeature === "roadmap" && <section role="tabpanel" className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
        <LearnHubPanel sport={learnSport} setSport={setLearnSport} />
      </section>}

      <div role="tabpanel" hidden={activeFeature !== "coach"}>
        <AIAssistant
          key={stream.id}
          context={{ page: "Watching a live stream", sport: slug, stream_title: stream.title }}
          videoRef={videoRef}
          embedded
          active={activeFeature === "coach"}
          onOpen={openCoach}
          onClose={closeCoach}
        />
      </div>
    </div>
  );

  if (splitView) {
    return (
      <main className="fixed bottom-0 left-0 right-0 top-16 z-40 flex flex-col overflow-y-auto bg-slate-50 lg:flex-row lg:overflow-hidden">
        <section className="relative h-[42vh] min-h-64 shrink-0 bg-black sm:h-[55vh] lg:h-full lg:w-[70vw]">
          <div className="absolute inset-0 overflow-hidden bg-black">
            <LiveVideo
              stream={stream}
              muted={broadcastMuted || (commentaryEnabled && status !== "error" && !error)}
              muteLocked={commentaryEnabled && status !== "error" && !error}
              onMutedChange={setBroadcastMuted}
              onVideoRef={bindVideoRef}
              className="h-full w-full object-contain"
            />
            {splitViewButton(true)}
            <div ref={audioRootRef} className="pointer-events-none absolute h-px w-px overflow-hidden opacity-0" aria-hidden="true" />
          </div>
        </section>
        <aside aria-label="Match features" className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain p-3 sm:p-4 lg:w-[30vw] lg:flex-none lg:p-4">
          <div className="mx-auto flex w-full max-w-xl flex-1 flex-col lg:mx-0 lg:max-w-none">
            {featurePanel}
            {commentaryEnabled && (
              <div className="mt-8 flex min-h-56 flex-1 flex-col items-center justify-center pb-4 text-center lg:mt-auto lg:min-h-72" aria-live="polite">
                <motion.div
                  role="img"
                  aria-label={speaking ? "AI commentator speaking" : "AI commentator ready"}
                  className="relative h-32 w-32 overflow-hidden rounded-full border border-amber-300/80 bg-[radial-gradient(circle_at_34%_26%,#fff0c6_0%,#e6b449_13%,#c43c2b_43%,#8b1c2a_74%,#551326_100%)] shadow-[0_12px_36px_rgba(128,28,36,0.17),inset_0_2px_12px_rgba(255,234,174,0.56)] sm:h-36 sm:w-36"
                  animate={speaking ? { scale: [1, 1.045, 0.99, 1.035, 1], boxShadow: ["0 12px 30px rgba(128,28,36,0.16)", "0 14px 42px rgba(190,65,39,0.3)", "0 12px 30px rgba(128,28,36,0.16)"] } : { scale: [1, 1.012, 1] }}
                  transition={speaking ? { duration: 1.05, repeat: Infinity, ease: "easeInOut" } : { duration: 4, repeat: Infinity, ease: "easeInOut" }}
                >
                  <motion.span aria-hidden="true" className="absolute -inset-[35%] rounded-[42%] bg-[conic-gradient(from_0deg,rgba(255,221,131,0)_0deg,rgba(255,218,124,0.88)_50deg,rgba(213,66,42,0.25)_105deg,rgba(255,196,86,0.78)_165deg,rgba(122,19,40,0.15)_235deg,rgba(255,221,131,0)_300deg)] mix-blend-screen blur-[2px]"
                    animate={speaking ? { rotate: 360, borderRadius: ["42% 58% 63% 37% / 43% 39% 61% 57%", "58% 42% 38% 62% / 54% 62% 38% 46%", "42% 58% 63% 37% / 43% 39% 61% 57%"] } : { rotate: 180, borderRadius: ["42% 58% 63% 37% / 43% 39% 61% 57%", "58% 42% 38% 62% / 54% 62% 38% 46%", "42% 58% 63% 37% / 43% 39% 61% 57%"] }}
                    transition={{ duration: speaking ? 4.2 : 14, repeat: Infinity, ease: "linear" }} />
                  <motion.span aria-hidden="true" className="absolute -inset-[18%] rounded-[48%] bg-[radial-gradient(ellipse_at_35%_35%,rgba(255,239,190,0.88),rgba(255,198,81,0.52)_28%,rgba(220,66,43,0.1)_61%,transparent_72%)] mix-blend-screen blur-md"
                    animate={speaking ? { x: ["-10%", "13%", "-4%", "-10%"], y: ["8%", "-9%", "12%", "8%"], rotate: [0, 120, 260, 360], scale: [0.9, 1.18, 0.96, 0.9] } : { x: ["-5%", "7%", "-5%"], y: ["-4%", "6%", "-4%"], rotate: [0, 180, 360], scale: [0.96, 1.04, 0.96] }}
                    transition={{ duration: speaking ? 2.8 : 9, repeat: Infinity, ease: "easeInOut" }} />
                  <motion.span aria-hidden="true" className="absolute inset-[17%] rounded-full border border-white/30"
                    animate={speaking ? { rotate: -360, scale: [0.94, 1.04, 0.94], opacity: [0.22, 0.58, 0.22] } : { rotate: -360, scale: [0.98, 1.02, 0.98], opacity: [0.18, 0.38, 0.18] }}
                    transition={{ duration: speaking ? 3.2 : 11, repeat: Infinity, ease: "linear" }} />
                  <span className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_30%_24%,rgba(255,255,255,0.62),transparent_24%),radial-gradient(circle_at_50%_110%,rgba(92,14,32,0.42),transparent_52%)]" />
                  <motion.span className="absolute inset-0 grid place-items-center text-white drop-shadow-[0_1px_4px_rgba(84,17,25,0.35)]" animate={speaking ? { scale: [1, 1.16, 0.9, 1.1, 1] } : { scale: [1, 1.04, 1] }} transition={{ duration: speaking ? 0.82 : 3, repeat: Infinity, ease: "easeInOut" }}>
                    <AudioLines size={34} strokeWidth={1.5} />
                  </motion.span>
                </motion.div>
                <p className="mt-4 text-[10px] font-extrabold uppercase tracking-[0.22em] text-rose-800">GamePulse voice</p>
                <p className="mt-1 text-xs font-semibold text-slate-600">{speaking ? "Speaking" : status === "connected" ? "Listening for the next moment" : status === "connecting" ? "Joining the commentary" : "AI commentator ready"}</p>
              </div>
            )}
          </div>
        </aside>
      </main>
    );
  }

  return (
    <main className="mx-auto grid max-w-7xl animate-fade-up gap-5 px-4 py-5 sm:px-6 sm:py-8">
      <div className="space-y-4">
        <div className="relative overflow-hidden rounded-3xl bg-black shadow-2xl">
          <LiveVideo
            stream={stream}
            muted={broadcastMuted || (commentaryEnabled && status !== "error" && !error)}
            muteLocked={commentaryEnabled && status !== "error" && !error}
            onMutedChange={setBroadcastMuted}
            onVideoRef={bindVideoRef}
            className="w-full aspect-video"
          />
          {splitViewButton(false)}
          <div ref={audioRootRef} className="pointer-events-none absolute h-px w-px overflow-hidden opacity-0" aria-hidden="true" />
        </div>
        {featurePanel}
      </div>
    </main>
  );
}
