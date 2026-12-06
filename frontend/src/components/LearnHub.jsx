import { useState } from "react";
import { Route, BookOpen, MapPin, Languages, Clapperboard, BookOpenCheck, ArrowUpRight } from "lucide-react";
import { motion } from "framer-motion";
import { SPORTS, SPORT_LIST } from "../theme";
import { Roadmap, RuleList, Positions, Glossary, Animations } from "./LearnPanels";

const TABS = [
  ["roadmap", "Roadmap", Route],
  ["rules", "Rules", BookOpen],
  ["positions", "Positions", MapPin],
  ["glossary", "Glossary", Languages],
  ["animations", "Animations", Clapperboard],
];

export default function LearnHub({ sport, setSport }) {
  const [tab, setTab] = useState("roadmap");
  const t = SPORTS[sport];
  const Hero = t.icon;

  return (
    <motion.main initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: "easeOut" }} className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-7">
      <motion.section layout className={`relative isolate overflow-hidden rounded-[2rem] p-6 sm:p-10 text-white bg-gradient-to-br ${t.grad} shadow-[0_24px_60px_-28px_rgba(136,19,55,0.65)]`}>
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_82%_5%,rgba(255,255,255,0.2),transparent_28%),linear-gradient(120deg,transparent_40%,rgba(69,10,10,0.16))]" />
        <motion.div aria-hidden="true" animate={{ rotate: [0, 6, 0], scale: [1, 1.03, 1] }} transition={{ duration: 12, repeat: Infinity, ease: "easeInOut" }} className="absolute -right-8 -top-10 -z-10 text-white/10">
          <Hero size={240} strokeWidth={0.8} />
        </motion.div>
        <div className="flex items-center gap-2 text-white/80">
          <BookOpenCheck size={15} strokeWidth={2.2} />
          <p className="text-[11px] font-extrabold tracking-[0.22em]">SPORT GUIDE <span className="mx-1 text-white/50">/</span> {t.name.toUpperCase()}</p>
        </div>
        <h1 className="mt-3 text-3xl sm:text-5xl font-black tracking-tight leading-[1.08]">Learn {t.name}<br className="hidden sm:block" /> from the ground up</h1>
        <p className="mt-3 max-w-xl text-sm sm:text-base text-white/80">A clear path through the rules, positions, terminology and animated lessons.</p>
        <div className="mt-7 flex gap-2 flex-wrap items-center">
          {SPORT_LIST.map((s) => {
            const Icon = SPORTS[s].icon;
            return (
              <motion.button whileHover={{ y: -2 }} whileTap={{ scale: 0.97 }} key={s} onClick={() => setSport(s)} className={`flex items-center gap-2 px-4 py-2.5 rounded-full text-sm font-bold transition ring-1 ring-white/15 ${s === sport ? "bg-white text-rose-900 shadow-lg shadow-rose-950/20" : "bg-white/10 text-white hover:bg-white/20"}`}>
                <Icon size={15} /> {SPORTS[s].name}
              </motion.button>
            );
          })}
        </div>
        <div className="absolute right-7 bottom-7 hidden lg:flex items-center gap-2 text-[11px] font-bold tracking-wide text-white/65"><span>YOUR GAME, UNDERSTOOD</span><ArrowUpRight size={14} /></div>
      </motion.section>

      <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-none">
        {TABS.map(([id, label, Icon]) => (
          <motion.button whileHover={{ y: -1 }} whileTap={{ scale: 0.97 }} key={id} onClick={() => setTab(id)} className={`whitespace-nowrap flex items-center gap-2 px-4 py-2.5 rounded-full text-sm font-bold transition ${tab === id ? "bg-slate-950 text-white shadow-lg shadow-slate-900/15" : "bg-white/80 text-slate-600 ring-1 ring-slate-200 hover:text-rose-800 hover:ring-rose-200"}`}>
            <Icon size={15} /> {label}
          </motion.button>
        ))}
      </div>

      <motion.section key={sport + tab} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }} className="min-h-48">
        {tab === "roadmap" && <Roadmap slug={sport} />}
        {tab === "rules" && <RuleList slug={sport} />}
        {tab === "positions" && <Positions slug={sport} />}
        {tab === "glossary" && <Glossary slug={sport} />}
        {tab === "animations" && <Animations slug={sport} />}
      </motion.section>
    </motion.main>
  );
}

export function LearnHubPanel({ sport, setSport }) {
  const [tab, setTab] = useState("roadmap");
  const current = SPORTS[sport];
  const SportIcon = current.icon;

  return (
    <div className="space-y-3">
      <section className="relative isolate overflow-hidden rounded-2xl bg-gradient-to-br from-rose-900 via-red-800 to-rose-600 p-4 text-white shadow-md shadow-rose-900/10">
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_85%_15%,rgba(255,255,255,0.22),transparent_34%)]" />
        <div className="flex items-center gap-2 text-white/75"><BookOpenCheck size={14} /><span className="text-[9px] font-extrabold uppercase tracking-[0.2em]">Sport guide</span></div>
        <div className="mt-2 flex items-center justify-between gap-3">
          <div><h3 className="text-lg font-black leading-tight">Learn {current.name}</h3><p className="mt-1 text-[11px] text-white/75">A guided path from basics to match insight.</p></div>
          <SportIcon aria-hidden="true" size={34} strokeWidth={1.4} className="shrink-0 text-white/55" />
        </div>
        <div className="mt-3 grid grid-cols-3 gap-1.5">
          {SPORT_LIST.map((key) => {
            const Icon = SPORTS[key].icon;
            const selected = key === sport;
            return (
              <button key={key} type="button" onClick={() => setSport(key)} aria-pressed={selected}
                className={`flex min-w-0 items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-[10px] font-extrabold transition ${selected ? "bg-white text-rose-900 shadow-sm" : "bg-white/10 text-white hover:bg-white/20"}`}>
                <Icon size={13} className="shrink-0" /><span className="truncate">{SPORTS[key].name}</span>
              </button>
            );
          })}
        </div>
      </section>

      <div role="tablist" aria-label={`${current.name} learning sections`} className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none">
        {TABS.map(([id, label, Icon]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-[10px] font-extrabold transition ${tab === id ? "bg-slate-950 text-white shadow-sm" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:text-rose-800"}`}>
            <Icon size={13} />{label}
          </button>
        ))}
      </div>

      <motion.section key={`${sport}-${tab}`} role="tabpanel" initial={{ opacity: 0, y: 7 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22 }} className="min-w-0">
        {tab === "roadmap" && <Roadmap slug={sport} />}
        {tab === "rules" && <RuleList slug={sport} />}
        {tab === "positions" && <Positions slug={sport} compact />}
        {tab === "glossary" && <Glossary slug={sport} compact />}
        {tab === "animations" && <Animations slug={sport} compact />}
      </motion.section>
    </div>
  );
}
