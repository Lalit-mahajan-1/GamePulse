import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Bell, X, Zap } from "lucide-react";
import { API } from "../api";

function relativeTime(timestamp) {
  const minutes = Math.floor((Date.now() - timestamp) / 60000);
  return minutes < 1 ? "Just now" : `${minutes} min ago`;
}

export default function LiveClashNotifier({
  streams,
  activeStream,
  open,
  onClose,
  onSwitchStream,
}) {
  const [radarState, setRadarState] = useState(null);
  const [notifications, setNotifications] = useState([]);
  const [toastQueue, setToastQueue] = useState([]);
  const seenToastKeys = useRef(new Set());

  const showToast = (alert) => {
    const key = `${alert.sport}:${alert.event_id || alert.title}`;
    if (seenToastKeys.current.has(key)) return;
    seenToastKeys.current.add(key);
    setToastQueue((previous) => [...previous, { ...alert, key, receivedAt: Date.now() }].slice(-12));
  };

  useEffect(() => {
    const currentSport = activeStream ? activeStream.category.toLowerCase() : "";
    const es = new EventSource(
      `${API}/api/notifications/stream?current_sport=${encodeURIComponent(currentSport)}`
    );

    es.addEventListener("radar", (event) => {
      try {
        const state = JSON.parse(event.data);
        setRadarState(state);
        Object.values(state.all_streams_status || {}).forEach((status) => {
          const moment = status.headline_event;
          if (moment?.title) {
            showToast({
              ...moment,
              sport: status.sport,
              stream_id: status.stream_id,
              alert_type: "MATCH_UPDATE",
            });
          }
        });
      } catch (error) {
        console.error("Notification radar parse error:", error);
      }
    });

    es.addEventListener("high_priority_alert", (event) => {
      try {
        const alert = JSON.parse(event.data);
        const key = `${alert.sport}:${alert.event_id}:${alert.alert_type}`;
        const receivedAt = Date.now();
        setNotifications((previous) => [
          { ...alert, receivedAt },
          ...previous.filter((item) => `${item.sport}:${item.event_id}:${item.alert_type}` !== key),
        ].slice(0, 20));
        showToast(alert);
      } catch (error) {
        console.error("Notification alert parse error:", error);
      }
    });

    return () => es.close();
  }, [activeStream]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const activeToast = toastQueue[0] || null;
  useEffect(() => {
    if (!activeToast) return undefined;
    const timer = window.setTimeout(() => {
      setToastQueue((previous) => previous[0]?.key === activeToast.key ? previous.slice(1) : previous);
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [activeToast]);

  const dismissToast = () => {
    if (activeToast) setToastQueue((previous) => previous[0]?.key === activeToast.key ? previous.slice(1) : previous);
  };

  const streamStatuses = Object.values(radarState?.all_streams_status || {});
  const currentMoments = streamStatuses
    .filter((status) => status.headline_event?.title)
    .map((status) => ({
      key: `phase:${status.sport}:${status.headline_event.title}`,
      sport: status.sport,
      title: status.headline_event.title,
      createdAt: null,
      streamId: status.stream_id,
    }));
  const alertMoments = notifications.map((item) => ({
    key: `alert:${item.sport}:${item.event_id}:${item.alert_type}`,
    sport: item.sport,
    title: item.title,
      createdAt: item.receivedAt,
    streamId: item.stream_id,
  }));
  const titles = [...alertMoments, ...currentMoments].filter(
    (item, index, all) => all.findIndex((candidate) => candidate.sport === item.sport && candidate.title === item.title) === index
  ).slice(0, 15);

  return (
    <>
    <AnimatePresence>
      {open && (
        <>
          <motion.button
            type="button"
            aria-label="Close notifications drawer"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[65] cursor-default bg-slate-950/30 backdrop-blur-[2px]"
          />
          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="notifications-title"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 34 }}
            className="fixed right-2 top-[4.5rem] z-[70] flex max-h-[70vh] w-[calc(100%-1rem)] max-w-sm flex-col overflow-hidden rounded-2xl border border-rose-100 bg-[#fffdfc] shadow-2xl sm:right-5"
          >
            <header className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <h2 id="notifications-title" className="font-black text-slate-900">Notifications</h2>
              </div>
              <button type="button" onClick={onClose} aria-label="Close notifications" className="grid h-9 w-9 place-items-center rounded-xl text-slate-500 transition hover:bg-rose-50 hover:text-rose-800">
                <X size={18} />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto px-4 py-2">
              {titles.length ? (
                <ul className="divide-y divide-slate-100">
                  {titles.map((item) => (
                    <li key={item.key}>
                      <button
                        type="button"
                        onClick={() => {
                          const stream = streams.find((candidate) => candidate.id === item.streamId);
                          if (stream && activeStream?.id !== stream.id) onSwitchStream(stream);
                        }}
                        className="flex w-full items-start gap-3 py-3 text-left transition hover:bg-rose-50/70"
                      >
                        <Bell size={14} className="mt-0.5 shrink-0 text-rose-700" />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold leading-snug text-slate-800">{item.title}</span>
                          <span className="mt-1 block text-[10px] font-bold uppercase tracking-wide text-slate-400">
                            {item.sport}{item.createdAt ? ` · ${relativeTime(item.createdAt)}` : ""}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-8 text-center text-xs text-slate-500">{radarState ? "No notifications yet." : "Connecting..."}</p>
              )}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
    <AnimatePresence>
      {activeToast && (
        <motion.div
          key={activeToast.key}
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: -12, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -8, scale: 0.98 }}
          transition={{ duration: 0.2 }}
          className="fixed bottom-5 right-3 z-[80] w-[calc(100%-1.5rem)] max-w-sm overflow-hidden rounded-2xl border border-rose-200 bg-white shadow-2xl shadow-rose-950/15 sm:bottom-6 sm:right-6"
        >
          <motion.div initial={{ scaleX: 1 }} animate={{ scaleX: 0 }} transition={{ duration: 4, ease: "linear" }} className="h-1 w-full origin-left bg-gradient-to-r from-rose-700 via-red-500 to-amber-400" />
          <div className="flex items-start gap-3 p-3.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-rose-50 text-rose-700"><Zap size={17} fill="currentColor" /></span>
            <button
              type="button"
              onClick={() => {
                const stream = streams.find((candidate) => candidate.id === activeToast.stream_id);
                if (stream && activeStream?.id !== stream.id) onSwitchStream(stream);
                dismissToast();
              }}
              className="min-w-0 flex-1 text-left"
            >
              <span className="block text-[9px] font-black uppercase tracking-[0.18em] text-rose-700">Important moment · {activeToast.sport}</span>
              <span className="mt-1 block text-sm font-extrabold leading-snug text-slate-900">{activeToast.title}</span>
              {activeToast.body && <span className="mt-1 line-clamp-2 block text-xs leading-relaxed text-slate-500">{activeToast.body}</span>}
              <span className="mt-2 inline-flex rounded-full bg-rose-800 px-3 py-1.5 text-[11px] font-extrabold text-white">
                {activeStream?.id === activeToast.stream_id ? "Watching this match" : `Switch to ${String(activeToast.sport).replace(/^./, (letter) => letter.toUpperCase())}`}
              </span>
            </button>
            <button type="button" aria-label="Dismiss alert" onClick={dismissToast} className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"><X size={15} /></button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
    </>
  );
}
