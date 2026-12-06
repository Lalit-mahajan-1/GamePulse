import React, { useEffect, useState } from "react";
import { Play, Pause, MapPin } from "lucide-react";
import { SPORTS } from "../theme";

function Pitch({ sport }) {
  const stroke = "rgba(255,255,255,.55)";
  const p = { fill: "none", stroke, strokeWidth: 2 };
  return (
    <svg viewBox="0 0 400 240" className="absolute inset-0 w-full h-full">
      {sport === "cricket" && (<><ellipse cx="200" cy="120" rx="185" ry="108" {...p} /><ellipse cx="200" cy="120" rx="110" ry="62" {...p} strokeDasharray="5 5" /><rect x="188" y="62" width="24" height="116" fill="rgba(255,255,255,.2)" stroke={stroke} /></>)}
      {sport === "football" && (<><rect x="12" y="12" width="376" height="216" {...p} /><line x1="200" y1="12" x2="200" y2="228" {...p} /><circle cx="200" cy="120" r="32" {...p} /><rect x="12" y="68" width="56" height="104" {...p} /><rect x="332" y="68" width="56" height="104" {...p} /></>)}
      {sport === "kabaddi" && (<><rect x="40" y="20" width="320" height="200" {...p} /><line x1="200" y1="20" x2="200" y2="220" {...p} /><line x1="130" y1="20" x2="130" y2="220" {...p} strokeDasharray="6 6" /><line x1="270" y1="20" x2="270" y2="220" {...p} strokeDasharray="6 6" /><line x1="100" y1="20" x2="100" y2="220" {...p} strokeDasharray="2 6" /><line x1="300" y1="20" x2="300" y2="220" {...p} strokeDasharray="2 6" /></>)}
    </svg>
  );
}

const pin = (i, n) => {
  const a = (i / n) * Math.PI * 2 + 0.6;
  const r = 28 + (i % 3) * 9;
  return { left: `${50 + Math.cos(a) * r}%`, top: `${50 + Math.sin(a) * r * 0.85}%` };
};

export default function AnimationPlayer({ anim, sport }) {
  const t = SPORTS[sport];
  const scenes = anim.scenes || [];
  const labels = anim.labels || [];
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(true);
  const ms = Math.max(2200, ((anim.duration_seconds || 30) / Math.max(scenes.length, 1)) * 300);

  useEffect(() => { setStep(0); setPlaying(true); }, [anim.title]);
  useEffect(() => {
    if (!playing || !scenes.length) return;
    const id = setTimeout(() => setStep((s) => (s + 1) % scenes.length), ms);
    return () => clearTimeout(id);
  }, [playing, step, ms, scenes.length]);

  const shown = Math.ceil(((step + 1) / Math.max(scenes.length, 1)) * labels.length);

  return (
    <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden">
      <div className={`relative aspect-[5/3] bg-gradient-to-br ${t.grad}`}>
        <Pitch sport={sport} />
        {labels.slice(0, shown).map((l, i) => (
          <span key={l} style={pin(i, labels.length)} className="absolute -translate-x-1/2 -translate-y-1/2 animate-pop flex items-center gap-1 bg-white text-slate-900 text-[11px] font-black px-2.5 py-1 rounded-full shadow-lg">
            <MapPin size={11} /> {l}
          </span>
        ))}
        <span className="absolute top-3 right-3 text-[10px] font-black bg-black/30 text-white rounded-full px-2 py-1">
          {anim.status === "ready" ? "ASSET READY" : "PREVIEW"}
        </span>
        <div key={step} className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/70 to-transparent p-4 text-white animate-fade-up">
          <p className="text-[11px] font-bold opacity-80">SCENE {step + 1} / {scenes.length}</p>
          <p className="text-sm font-semibold">{scenes[step]}</p>
        </div>
      </div>
      <div className="p-4 flex items-center gap-3">
        <button onClick={() => setPlaying((p) => !p)} className="w-9 h-9 rounded-full bg-slate-900 text-white grid place-items-center">
          {playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
        </button>
        <div className="flex gap-1.5 flex-1">
          {scenes.map((_, i) => (
            <button key={i} onClick={() => { setStep(i); setPlaying(false); }} className={`h-1.5 flex-1 rounded-full transition ${i <= step ? t.solid : "bg-slate-200"}`} />
          ))}
        </div>
        <span className="text-xs text-slate-400 font-bold">{anim.duration_seconds}s</span>
      </div>
      <div className="px-4 pb-4">
        <p className="font-black">{anim.title}</p>
        <p className="text-sm text-slate-500">{anim.description}</p>
      </div>
    </div>
  );
}
