import { AnimatePresence, motion } from "framer-motion";
import { GraduationCap, Play } from "lucide-react";
import { toSlug } from "../api";
import { SPORTS, SPORT_LIST } from "../theme";
import LiveVideo from "./LiveVideo";

export default function StreamCarousel({ streams, currentIndex, setCurrentIndex, onSelectStream, onOpenLearn }) {
  const active = streams[currentIndex];
  const slug = toSlug(active.category);
  const sport = SPORTS[slug] || SPORTS.cricket;
  const SportIcon = sport.icon;

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      <section className="mx-auto max-w-5xl">
        <div className="relative aspect-video overflow-hidden rounded-[2rem] bg-slate-950 shadow-[0_28px_70px_-28px_rgba(15,23,42,0.48)] ring-1 ring-slate-900/10">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={active.id}
              initial={{ opacity: 0, x: 24, scale: 1.01 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: -18, scale: 0.99 }}
              transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
              className="absolute inset-0"
            >
              <LiveVideo stream={active} className="absolute inset-0 h-full w-full object-cover opacity-80" />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/15 to-transparent" />
              <div className="absolute bottom-0 p-5 sm:p-8 text-white">
                <span className={`inline-flex items-center gap-1.5 text-xs font-black tracking-widest px-3 py-1 rounded-full bg-gradient-to-r ${sport.grad}`}>
                  <SportIcon size={13} /> {active.category}
                </span>
                <h1 className="mt-3 text-2xl sm:text-4xl font-black leading-tight max-w-2xl">{active.title}</h1>
                <div className="mt-4 flex flex-wrap gap-3">
                  <button onClick={() => onSelectStream(active)} className="flex items-center gap-2 px-5 py-2.5 rounded-full bg-white text-slate-900 font-black hover:scale-105 transition shadow-lg">
                    <Play size={16} fill="currentColor" /> Watch now
                  </button>
                  <button onClick={() => onOpenLearn(slug)} className="flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/15 backdrop-blur text-white font-bold hover:bg-white/25 transition">
                    <GraduationCap size={17} /> Learn {sport.name}
                  </button>
                </div>
              </div>
            </motion.div>
          </AnimatePresence>
        </div>

        <div className="mt-4 flex items-center justify-center gap-3" role="group" aria-label="Choose a featured stream">
          {streams.map((stream, index) => (
            <button
              key={stream.id}
              type="button"
              onClick={() => setCurrentIndex(index)}
              aria-label={`Show ${stream.title}`}
              aria-current={index === currentIndex ? "true" : undefined}
              className={`h-2.5 rounded-full transition-all duration-300 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-rose-200 ${index === currentIndex ? "w-8 bg-rose-700" : "w-2.5 bg-slate-300 hover:bg-rose-300"}`}
            />
          ))}
        </div>
      </section>

      <section className="mt-7 rounded-3xl border border-rose-100 bg-white/80 p-5 sm:p-6 shadow-sm">
        <div className="mb-4">
          <p className="text-[11px] font-extrabold tracking-[0.2em] text-rose-700">SPORT GUIDE</p>
          <h2 className="mt-1 text-lg font-black text-slate-900">Choose a sport to learn</h2>
        </div>
        <div className="flex flex-wrap gap-3">
          {SPORT_LIST.map((sportSlug) => {
            const guide = SPORTS[sportSlug];
            const Icon = guide.icon;
            return (
              <motion.button
                key={sportSlug}
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => onOpenLearn(sportSlug)}
                className="flex items-center gap-2.5 rounded-2xl bg-rose-50 px-4 py-3 text-sm font-bold text-rose-900 ring-1 ring-rose-100 transition hover:bg-rose-100 hover:ring-rose-200"
              >
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-rose-800 to-red-500 text-white shadow-sm shadow-rose-900/20">
                  <Icon size={18} />
                </span>
                Learn {guide.name}
              </motion.button>
            );
          })}
        </div>
      </section>
    </main>
  );
}
