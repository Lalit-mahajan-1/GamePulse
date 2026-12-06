import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, MapPin, Target, Search } from "lucide-react";
import { useApi } from "../hooks";
import { SPORTS } from "../theme";
import AnimationPlayer from "./AnimationPlayer";

const LEVEL = {
  beginner: "bg-emerald-100 text-emerald-700",
  intermediate: "bg-amber-100 text-amber-700",
  advanced: "bg-rose-100 text-rose-700",
};

function Status({ r, empty = "Nothing here yet." }) {
  if (r.loading) return <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-16 rounded-2xl bg-slate-200/60 animate-pulse" />)}</div>;
  if (r.error) return <p className="text-sm text-rose-600 bg-rose-50 rounded-xl p-4">Couldn't load data. Check the API and that the database is seeded.</p>;
  if (!r.data?.length) return <p className="text-sm text-slate-500">{empty}</p>;
  return null;
}

export function Roadmap({ slug }) {
  const r = useApi(`/api/sports/${slug}/roadmap`);
  const [open, setOpen] = useState(null);
  const mods = useMemo(() => {
    const m = new Map();
    (r.data || []).forEach((x) => {
      if (!m.has(x.order_index)) m.set(x.order_index, { ...x, topics: [] });
      if (x.topic) m.get(x.order_index).topics.push(x);
    });
    return [...m.values()];
  }, [r.data]);
  const t = SPORTS[slug];
  const st = Status({ r });
  if (st) return st;

  return (
    <ol className="relative border-l-2 border-slate-200 ml-4 space-y-5">
      {mods.map((m) => (
        <li key={m.order_index} className="ml-6 animate-fade-up">
          <span className={`absolute -left-[17px] w-8 h-8 rounded-full text-white font-black text-sm grid place-items-center bg-gradient-to-br ${t.grad}`}>{m.order_index}</span>
          <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="font-black">{m.module}</p>
              <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${LEVEL[m.level]}`}>{m.level}</span>
            </div>
            {m.topics.map((tp) => (
              <div key={tp.topic} className="mt-2">
                <button onClick={() => setOpen(open === tp.topic ? null : tp.topic)} className={`flex items-center gap-1 text-sm font-bold ${t.text} hover:underline`}>
                  {open === tp.topic ? <ChevronDown size={15} /> : <ChevronRight size={15} />} {tp.topic}
                </button>
                {open === tp.topic && <p className="mt-1 text-sm text-slate-600 animate-fade-up">{tp.content}</p>}
              </div>
            ))}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function RuleList({ slug, compact = false }) {
  const r = useApi(`/api/sports/${slug}/rules`);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(null);
  const list = (r.data || []).filter((x) => (x.title + x.summary + x.category).toLowerCase().includes(q.toLowerCase()));
  const st = Status({ r });
  const t = SPORTS[slug];

  return (
    <div className="space-y-3">
      {!compact && (
        <div className="relative">
          <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search rules..." className="w-full rounded-full bg-white ring-1 ring-slate-200 focus:ring-2 focus:ring-rose-500 outline-none pl-10 pr-4 py-2.5 text-sm shadow-sm" />
        </div>
      )}
      {st}
      {list.map((x) => {
        const on = open === x.code;
        return (
          <div key={x.code} className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
            <button onClick={() => setOpen(on ? null : x.code)} className="w-full text-left p-4 flex items-start justify-between gap-3">
              <div>
                <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ring-1 ${t.soft}`}>{x.category}</span>
                <p className="mt-1.5 font-black">{x.title}</p>
                <p className="text-sm text-slate-500">{x.summary}</p>
              </div>
              {on ? <ChevronDown size={18} className="text-slate-400 shrink-0" /> : <ChevronRight size={18} className="text-slate-400 shrink-0" />}
            </button>
            {on && (
              <div className="px-4 pb-4 text-sm space-y-2 animate-fade-up">
                <p className="text-slate-700">{x.explanation}</p>
                {x.conditions && <p><b>Conditions:</b> <span className="text-slate-600">{x.conditions}</span></p>}
                {x.exceptions && <p><b>Exceptions:</b> <span className="text-slate-600">{x.exceptions}</span></p>}
                {x.example && <p className="bg-slate-50 rounded-xl p-3"><b>Example:</b> {x.example}</p>}
                <p className="text-[11px] text-slate-400">Source: {x.source_title}</p>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function Positions({ slug, compact = false }) {
  const r = useApi(`/api/sports/${slug}/positions`);
  const st = Status({ r });
  const t = SPORTS[slug];
  if (st) return st;
  return (
    <div className={`grid gap-4 ${compact ? "grid-cols-1" : "sm:grid-cols-2"}`}>
      {r.data.map((p, i) => (
        <div key={p.name} style={{ animationDelay: `${i * 50}ms` }} className="animate-fade-up bg-white rounded-2xl p-4 border border-slate-100 shadow-sm">
          <p className={`font-black ${t.text}`}>{p.name}</p>
          <p className="flex items-start gap-1.5 text-xs text-slate-400 mt-1"><MapPin size={13} className="mt-0.5 shrink-0" /> {p.field_location}</p>
          <p className="text-sm text-slate-600 mt-2">{p.responsibilities}</p>
          <p className="flex items-start gap-1.5 text-xs mt-2 font-semibold text-slate-500"><Target size={13} className="mt-0.5 shrink-0" /> {p.strategic_purpose}</p>
        </div>
      ))}
    </div>
  );
}

export function Glossary({ slug, compact = false }) {
  const r = useApi(`/api/sports/${slug}/concepts`);
  const st = Status({ r });
  if (st) return st;
  return (
    <div className={`grid gap-3 ${compact ? "grid-cols-1" : "sm:grid-cols-2"}`}>
      {r.data.map((c) => (
        <div key={c.term} className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm">
          <p className="font-black">{c.term}</p>
          <p className="text-sm text-slate-600">{c.definition}</p>
          {c.example && <p className="text-xs text-slate-400 mt-1 italic">"{c.example}"</p>}
        </div>
      ))}
    </div>
  );
}

export function Animations({ slug, compact = false }) {
  const r = useApi(`/api/sports/${slug}/animations`);
  const st = Status({ r });
  if (st) return st;
  return (
    <div className={`grid gap-5 ${compact ? "grid-cols-1" : "md:grid-cols-2"}`}>
      {r.data.map((a) => <AnimationPlayer key={a.title} anim={a} sport={slug} />)}
    </div>
  );
}
