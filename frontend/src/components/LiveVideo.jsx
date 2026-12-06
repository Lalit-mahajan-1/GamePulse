import { useCallback, useEffect, useRef, useState } from "react";
import { Maximize, Minimize, Play, Settings, Volume2 } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { API } from "../api";

export default function LiveVideo({
  stream,
  className,
  muted,
  muteLocked = false,
  onMutedChange,
  onVideoRef,
}) {
  const videoRef = useRef(null);
  const playerRef = useRef(null);
  const settingsRef = useRef(null);
  const [needsGesture, setNeedsGesture] = useState(false);
  const [localMuted, setLocalMuted] = useState(muted ?? true);
  const [volume, setVolume] = useState(0.8);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const isMuted = typeof muted === "boolean" ? muted : localMuted;

  useEffect(() => {
    if (videoRef.current) videoRef.current.volume = volume;
  }, [volume]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement === playerRef.current);
    };
    const onPointerDown = (event) => {
      if (settingsRef.current && !settingsRef.current.contains(event.target)) {
        setSettingsOpen(false);
      }
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, []);

  const toggleMuted = () => {
    if (muteLocked) return;
    const nextMuted = !isMuted;
    if (typeof muted === "boolean") onMutedChange?.(nextMuted);
    else setLocalMuted(nextMuted);
  };

  const toggleFullscreen = async () => {
    const player = playerRef.current;
    if (!player) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (player.requestFullscreen) await player.requestFullscreen();
      else videoRef.current?.webkitEnterFullscreen?.();
    } catch (error) {
      console.warn("Could not toggle video fullscreen:", error);
    }
  };

  const syncPlayback = useCallback(async () => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;

    const requestStartedAt = Date.now() / 1000;
    try {
      const query = new URLSearchParams({ duration_seconds: String(video.duration) });
      const response = await fetch(`${API}/api/streams/${stream.id}/time?${query}`);
      if (!response.ok) return;

      const timing = await response.json();
      if (videoRef.current !== video || !Number.isFinite(timing.current_time_seconds)) return;

      const networkDelay = Math.max(0, Date.now() / 1000 - requestStartedAt);
      const livePosition = (timing.current_time_seconds + networkDelay) % video.duration;
      if (Math.abs(video.currentTime - livePosition) > 1.25) video.currentTime = livePosition;
      video.play()
        .then(() => setNeedsGesture(false))
        .catch(() => { if (!isMuted) setNeedsGesture(true); });
    } catch {
      // Keep the clip playing locally if the timing endpoint is temporarily unavailable.
    }
  }, [isMuted, stream.id]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;

    video.addEventListener("loadedmetadata", syncPlayback);
    if (video.readyState >= 1) syncPlayback();
    const interval = window.setInterval(syncPlayback, 20000);

    return () => {
      video.removeEventListener("loadedmetadata", syncPlayback);
      window.clearInterval(interval);
    };
  }, [syncPlayback, stream.stream_url]);

  return (
    <div ref={playerRef} className={`group relative h-full w-full overflow-hidden bg-black ${isFullscreen ? "flex items-center justify-center" : ""}`}>
      <video
        ref={(node) => {
          videoRef.current = node;
          onVideoRef?.(node);
        }}
        src={stream.stream_url}
        autoPlay
        loop
        muted={isMuted}
        playsInline
        preload="auto"
        onPlaying={() => setNeedsGesture(false)}
        className={isFullscreen ? "h-full w-full object-contain" : className}
      />
      <div className="absolute right-3 top-3 z-20 flex items-center gap-2 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
        <div ref={settingsRef} className="relative">
          <button
            type="button"
            aria-label="Video settings"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((open) => !open)}
            className="grid h-10 w-10 place-items-center rounded-full bg-slate-950/65 text-white ring-1 ring-white/20 backdrop-blur transition hover:bg-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <Settings size={18} />
          </button>
          <AnimatePresence>
            {settingsOpen && (
              <motion.div
                initial={{ opacity: 0, y: -6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -4, scale: 0.98 }}
                transition={{ duration: 0.15 }}
                className="absolute right-0 top-12 w-64 rounded-2xl border border-white/10 bg-slate-950/95 p-4 text-white shadow-2xl backdrop-blur-xl"
              >
                <p className="mb-3 text-[10px] font-extrabold uppercase tracking-[0.16em] text-white/55">Playback settings</p>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-semibold">Broadcast audio</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={!isMuted}
                    aria-label="Toggle broadcast audio"
                    disabled={muteLocked}
                    onClick={toggleMuted}
                    className={`relative h-7 w-12 rounded-full transition ${!isMuted ? "bg-rose-600" : "bg-white/20"} ${muteLocked ? "cursor-not-allowed opacity-50" : ""}`}
                  >
                    <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${!isMuted ? "left-6" : "left-1"}`} />
                  </button>
                </div>
                <label className={`mt-4 block ${isMuted || muteLocked ? "opacity-45" : ""}`}>
                  <span className="mb-2 flex items-center justify-between text-xs font-semibold text-white/75">
                    <span className="flex items-center gap-2"><Volume2 size={14} /> Volume</span>
                    <span>{Math.round(volume * 100)}%</span>
                  </span>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={volume}
                    disabled={isMuted || muteLocked}
                    onChange={(event) => setVolume(Number(event.target.value))}
                    className="h-1.5 w-full cursor-pointer accent-rose-500 disabled:cursor-not-allowed"
                  />
                </label>
                {muteLocked && <p className="mt-3 text-[11px] leading-relaxed text-white/50">Broadcast audio is muted while AI commentary is on.</p>}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
        <button
          type="button"
          aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
          onClick={toggleFullscreen}
          className="grid h-10 w-10 place-items-center rounded-full bg-slate-950/65 text-white ring-1 ring-white/20 backdrop-blur transition hover:bg-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          {isFullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
        </button>
      </div>
      {needsGesture && !isMuted && (
        <button
          type="button"
          onClick={() => videoRef.current?.play().then(() => setNeedsGesture(false)).catch(() => {})}
          className="absolute inset-0 z-10 flex items-center justify-center bg-slate-950/25 text-white"
        >
          <span className="flex items-center gap-2 rounded-full bg-rose-800 px-5 py-3 text-sm font-bold shadow-xl">
            <Play size={16} fill="currentColor" /> Play live
          </span>
        </button>
      )}
    </div>
  );
}
