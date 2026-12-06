import { ArrowLeft, Bell, MessageCircleQuestion, Shield } from "lucide-react";

export default function Navbar({ view, activeStream, onBack, onHome, onOpenCoach, coachActive = false, notificationsOpen, onToggleNotifications, hideNotifications = false }) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/85 backdrop-blur-2xl">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {activeStream && view === "live" && (
            <button onClick={onBack} aria-label="Back" className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 grid place-items-center text-slate-700 transition">
              <ArrowLeft size={18} />
            </button>
          )}
          {view === "learn" && (
            <button onClick={onBack} aria-label="Back to GamePulse home" className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 grid place-items-center text-slate-700 transition">
              <ArrowLeft size={18} />
            </button>
          )}
          <button type="button" onClick={onHome} aria-label="GamePulse home" className="flex items-center gap-2.5 text-left">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-rose-800 via-red-700 to-rose-500 grid place-items-center text-white shadow-lg shadow-rose-900/20 ring-1 ring-white/30">
              <Shield size={19} strokeWidth={2.2} />
            </div>
            <div className="leading-tight">
              <p className="text-lg font-black tracking-tight">Game<span className="text-rose-700">Pulse</span></p>
              <p className="hidden sm:block text-[9px] font-bold tracking-[0.18em] text-slate-400">SPORTS NETWORK</p>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenCoach}
            aria-label={activeStream && view === "live" ? "Open GamePulse Coach beside the video" : "Open GamePulse Coach"}
            title="Ask GamePulse Coach"
            aria-pressed={coachActive}
            className={`grid h-10 w-10 place-items-center rounded-full ring-1 transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rose-200 ${coachActive ? "bg-rose-800 text-white ring-rose-800" : "bg-white text-slate-600 ring-slate-200 hover:bg-rose-50 hover:text-rose-800"}`}
          >
            <MessageCircleQuestion size={18} />
          </button>
          {!hideNotifications && <button
            type="button"
            onClick={onToggleNotifications}
            aria-label={notificationsOpen ? "Close notifications" : "Open notifications"}
            aria-expanded={notificationsOpen}
            className={`relative grid h-10 w-10 place-items-center rounded-full ring-1 transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rose-200 ${notificationsOpen ? "bg-rose-800 text-white ring-rose-800" : "bg-white text-slate-600 ring-slate-200 hover:bg-rose-50 hover:text-rose-800"}`}
          >
            <Bell size={18} />
            <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white" />
          </button>}
        </div>
      </div>
    </header>
  );
}
