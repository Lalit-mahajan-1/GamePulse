import { useState, useEffect, useMemo } from "react";
import Navbar from "./components/Navbar";
import StreamCarousel from "./components/StreamCarousel";
import LivePlayer from "./components/LivePlayer";
import LearnHub from "./components/LearnHub";
import AIAssistant from "./components/AIAssistant";
import { API, toSlug } from "./api";
import LiveClashNotifier from "./components/LiveClashNotifier";


export default function App() {
  const [streams, setStreams] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [activeStream, setActiveStream] = useState(null);
  const [view, setView] = useState("live");
  const [learnSport, setLearnSport] = useState("cricket");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [splitView, setSplitView] = useState(false);
  const [activeFeature, setActiveFeature] = useState("commentary");

  useEffect(() => {
    fetch(`${API}/api/streams`).then((r) => r.json()).then(setStreams).catch((e) => console.error(e));
  }, []);

  useEffect(() => {
    if (view !== "live" || activeStream || streams.length === 0) return;
    const t = setInterval(() => setCurrentIndex((p) => (p + 1) % streams.length), 6000);
    return () => clearInterval(t);
  }, [view, activeStream, currentIndex, streams.length]);

  const openLearn = (sport) => {
    if (sport) setLearnSport(sport);
    setActiveStream(null);
    setSplitView(false);
    setActiveFeature("commentary");
    setView("learn");
  };

  const goHome = () => {
    setActiveStream(null);
    setSplitView(false);
    setActiveFeature("commentary");
    setView("live");
  };

  const selectStream = (stream) => {
    setActiveStream(stream);
    setView("live");
  };

  // what the coach knows about the current screen
  const coachContext = useMemo(() => {
    if (view === "learn") return { page: "Learn Hub", sport: learnSport };
    if (activeStream) return { page: "Watching a live stream", sport: toSlug(activeStream.category), stream_title: activeStream.title };
    const s = streams[currentIndex];
    return { page: "Home dashboard", sport: s ? toSlug(s.category) : null };
  }, [view, learnSport, activeStream, streams, currentIndex]);

  return (
    <div className="min-h-screen bg-[#faf9f8] bg-grid-pattern text-slate-900 selection:bg-rose-700 selection:text-white">
      <Navbar
        view={view}
        activeStream={activeStream}
        onBack={goHome}
        onHome={goHome}
        onOpenCoach={() => {
          if (activeStream) {
            setActiveFeature("coach");
            setSplitView(true);
            setNotificationsOpen(false);
          } else {
            window.dispatchEvent(new CustomEvent("gp:ask"));
          }
        }}
        coachActive={activeFeature === "coach"}
        notificationsOpen={notificationsOpen}
        onToggleNotifications={() => setNotificationsOpen((open) => !open)}
      />
      
      {streams.length > 0 && (
        <LiveClashNotifier
          streams={streams}
          activeStream={activeStream}
          open={notificationsOpen}
          onClose={() => setNotificationsOpen(false)}
          onSwitchStream={(stream) => {
            selectStream(stream);
            setNotificationsOpen(false);
          }}
        />
      )}
      {view === "learn" ? (
        <LearnHub sport={learnSport} setSport={setLearnSport} />
      ) : streams.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-[70vh] gap-3">
          <div className="w-8 h-8 border-4 border-rose-700 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm font-semibold text-slate-500">Connecting to GamePulse Live Server...</p>
        </div>
      ) : !activeStream ? (
        <StreamCarousel streams={streams} currentIndex={currentIndex} setCurrentIndex={setCurrentIndex} onSelectStream={selectStream} onOpenLearn={openLearn} />
      ) : (
        <LivePlayer
          stream={activeStream}
          activeFeature={activeFeature}
          onFeatureChange={setActiveFeature}
          splitView={splitView}
          onSplitViewChange={(enabled) => {
            setSplitView(enabled);
            if (enabled) setNotificationsOpen(false);
          }}
        />
      )}

      {!activeStream && <AIAssistant context={coachContext} showLauncher={false} />}
    </div>
  );
}
