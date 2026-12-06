import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Compass,
  Activity,
  Zap,
  ShieldAlert,
  TrendingUp,
  Target,
} from "lucide-react";
import { API } from "../api";

function formatTime(seconds = 0) {
  const value = Math.max(0, Math.floor(seconds));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}

export default function TacticalDashboard({ sport, streamId, videoRef, compact = false }) {
  const [snapshot, setSnapshot] = useState(null);
  const [displaySnapshot, setDisplaySnapshot] = useState(null);

  useEffect(() => {
    let mounted = true;
    let requestPending = false;

    const fetchTactics = async () => {
      const duration = videoRef?.current?.duration;
      const currentTime = videoRef?.current?.currentTime;
      if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(currentTime) || requestPending) return;

      requestPending = true;
      try {
        const query = new URLSearchParams({
          stream_id: String(streamId),
          duration_seconds: String(duration),
          current_time_seconds: String(currentTime),
        });
        const res = await fetch(`${API}/api/commentary/tactics/${sport.toLowerCase()}/live?${query}`);
        if (!res.ok) throw new Error(`Tactical sync failed (${res.status})`);
        const data = await res.json();
        if (mounted) {
          setSnapshot(data);
          if (data.tactical_map) setDisplaySnapshot(data);
          else if (data.status === "no_active_tactic" && data.current_time_seconds < 3) {
            setDisplaySnapshot(null);
          }
        }
      } catch (err) {
        console.error("Failed to fetch live tactics:", err);
        if (mounted) setSnapshot({ status: "sync_error" });
      } finally {
        requestPending = false;
      }
    };

    void fetchTactics();
    const interval = setInterval(fetchTactics, 1000);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [sport, streamId, videoRef]);

  const visibleSnapshot = snapshot?.tactical_map ? snapshot : displaySnapshot;
  if (!visibleSnapshot?.tactical_map) {
    const message = snapshot?.status === "no_tactical_data"
        ? "No tactical analysis is available for this sport yet."
      : snapshot?.status === "sync_error"
        ? "Tactical analysis is reconnecting to the shared match clock..."
      : snapshot?.status === "no_active_tactic"
        ? "Tactical analysis will appear with the first analyzed moment."
        : "Syncing tactical analysis to the shared match clock...";

    return (
      <div role="status" className="mt-6 flex items-center gap-3 rounded-3xl border border-slate-200 bg-white p-5 text-sm font-medium text-slate-600 shadow-sm">
        <Activity className="h-5 w-5 shrink-0 text-rose-700" />
        <span>{message}</span>
      </div>
    );
  }

  const { tactical_map, tactical_feed, live_charts, active_phase, match_phase: matchPhase } = visibleSnapshot;

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      className={`mt-4 grid grid-cols-1 gap-4 ${compact ? "lg:grid-cols-1" : "lg:grid-cols-12"}`}
    >
      {/* =================================================================
          1. LIVE 2D TACTICAL MAP (4 Columns)
         ================================================================= */}
      <div className={`${compact ? "lg:col-span-1" : "lg:col-span-4"} bg-white rounded-3xl border border-slate-200/90 p-4 shadow-[0_15px_40px_-15px_rgba(15,23,42,0.07)] flex flex-col justify-between`}>
        <div>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <Compass className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Live Tactical Map
                </h3>
                <p className="text-[11px] font-semibold text-slate-400">
                  {tactical_map.formation_name}
                </p>
                {matchPhase?.title && (
                  <p className="mt-0.5 text-[10px] font-semibold text-rose-700">
                    Match phase: {matchPhase.title}
                  </p>
                )}
              </div>
            </div>
            <span className="px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-emerald-50 text-emerald-600 border border-emerald-200">
              Match time {formatTime(snapshot.current_time_seconds)}
            </span>
          </div>

          {/* 2D SVG Pitch / Oval / Mat */}
          <div className="relative aspect-square w-full rounded-2xl overflow-hidden bg-gradient-to-b from-emerald-900 to-emerald-950 border border-emerald-800 shadow-inner">
            <svg viewBox="0 0 100 100" className="w-full h-full">
              <defs>
                <marker
                  id="arrow-attack"
                  viewBox="0 0 10 10"
                  refX="6"
                  refY="5"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#38bdf8" />
                </marker>
                <marker
                  id="arrow-wicket"
                  viewBox="0 0 10 10"
                  refX="6"
                  refY="5"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#f43f5e" />
                </marker>
              </defs>

              {/* SPORT SURFACE MARKINGS */}
              {tactical_map.surface === "cricket_oval" && (
                <>
                  {/* Boundary Rope */}
                  <circle
                    cx="50"
                    cy="50"
                    r="45"
                    fill="none"
                    stroke="rgba(255,255,255,0.25)"
                    strokeWidth="0.8"
                  />
                  {/* 30-Yard Fielding Circle */}
                  <circle
                    cx="50"
                    cy="50"
                    r="24"
                    fill="none"
                    stroke="rgba(255,255,255,0.2)"
                    strokeDasharray="2 2"
                    strokeWidth="0.6"
                  />
                  {/* Cricket Pitch Strip */}
                  <rect
                    x="47"
                    y="38"
                    width="6"
                    height="24"
                    rx="1"
                    fill="#d6b386"
                    opacity="0.85"
                  />
                </>
              )}

              {tactical_map.surface === "football_pitch" && (
                <>
                  <rect
                    x="4"
                    y="8"
                    width="92"
                    height="84"
                    fill="none"
                    stroke="rgba(255,255,255,0.25)"
                    strokeWidth="0.8"
                  />
                  <line
                    x1="50"
                    y1="8"
                    x2="50"
                    y2="92"
                    stroke="rgba(255,255,255,0.25)"
                    strokeWidth="0.6"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r="11"
                    fill="none"
                    stroke="rgba(255,255,255,0.25)"
                    strokeWidth="0.6"
                  />
                  <rect
                    x="80"
                    y="26"
                    width="16"
                    height="48"
                    fill="none"
                    stroke="rgba(255,255,255,0.25)"
                    strokeWidth="0.6"
                  />
                </>
              )}

              {tactical_map.surface === "kabaddi_mat" && (
                <>
                  <rect
                    x="6"
                    y="10"
                    width="88"
                    height="80"
                    fill="none"
                    stroke="rgba(255,255,255,0.3)"
                    strokeWidth="0.8"
                  />
                  {/* Midline */}
                  <line
                    x1="44"
                    y1="10"
                    x2="44"
                    y2="90"
                    stroke="rgba(255,255,255,0.4)"
                    strokeWidth="1"
                  />
                  {/* Baulk Line */}
                  <line
                    x1="68"
                    y1="10"
                    x2="68"
                    y2="90"
                    stroke="rgba(255,255,255,0.25)"
                    strokeDasharray="2 2"
                    strokeWidth="0.7"
                  />
                  {/* Bonus Line */}
                  <line
                    x1="78"
                    y1="10"
                    x2="78"
                    y2="90"
                    stroke="rgba(251,191,36,0.4)"
                    strokeWidth="0.7"
                  />
                </>
              )}

              {/* HIGHLIGHTED TACTICAL DANGER / SPACE ZONE */}
              {tactical_map.highlight_zone && (
                <g>
                  <circle
                    cx={tactical_map.highlight_zone.x}
                    cy={tactical_map.highlight_zone.y}
                    r={tactical_map.highlight_zone.r}
                    fill="rgba(56, 189, 248, 0.16)"
                    stroke="rgba(56, 189, 248, 0.55)"
                    strokeDasharray="2 1"
                    strokeWidth="0.6"
                  />
                </g>
              )}

              {/* MOVEMENT / SHOT / PASS ARROWS */}
              {tactical_map.arrows.map((arr, i) => {
                const isWicket = arr.type === "wicket";
                return (
                  <g key={i}>
                    <line
                      x1={arr.from[0]}
                      y1={arr.from[1]}
                      x2={arr.to[0]}
                      y2={arr.to[1]}
                      stroke={isWicket ? "#f43f5e" : "#38bdf8"}
                      strokeWidth="1.4"
                      strokeDasharray={arr.type === "delivery" ? "2 1" : "none"}
                      markerEnd={
                        isWicket ? "url(#arrow-wicket)" : "url(#arrow-attack)"
                      }
                    />
                  </g>
                );
              })}

              {/* PLAYER NODES */}
              {tactical_map.players.map((p) => {
                const isAttack = p.role === "attack";
                return (
                  <g key={p.id}>
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={isAttack ? "2.8" : "2.3"}
                      fill={isAttack ? "#f59e0b" : "#ffffff"}
                      stroke="#0f172a"
                      strokeWidth="0.6"
                    />
                    <text
                      x={p.x}
                      y={p.y - 3.6}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize="3.1"
                      fontWeight="700"
                    >
                      {p.label}
                    </text>
                  </g>
                );
              })}
            </svg>

            {/* Bottom Map Legend Overlay */}
            <div className="absolute bottom-2.5 inset-x-3 bg-black/65 backdrop-blur-md px-3 py-1.5 rounded-xl flex items-center justify-between text-[10px] text-white font-semibold">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-400" /> Attack
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-white" /> Defense
              </span>
              <span className="text-sky-300 truncate max-w-[130px]">
                {tactical_map.highlight_zone?.label}
              </span>
            </div>
          </div>
        </div>

        {/* Active Phase Strategy Pill */}
        {active_phase && (
          <div className="mt-4 p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
            <div className="flex items-center justify-between text-xs font-extrabold text-slate-800 mb-1">
              <span className="uppercase tracking-wider text-indigo-600">
                Phase: {active_phase.phase}
              </span>
              {active_phase.overs && (
                <span className="text-slate-400">Overs {active_phase.overs}</span>
              )}
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              {active_phase.tactical_recommendation}
            </p>
          </div>
        )}
      </div>

      {/* =================================================================
          2. LIVE TACTICAL FEED (4 Columns)
         ================================================================= */}
      <div className={`${compact ? "lg:col-span-1" : "lg:col-span-4"} bg-white rounded-3xl border border-slate-200/90 p-4 shadow-[0_15px_40px_-15px_rgba(15,23,42,0.07)] flex flex-col`}>
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <Zap className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Live Tactical Feed
              </h3>
              <p className="text-[11px] font-semibold text-slate-400">
                What happened • Why it matters • Counter-move
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-3 overflow-y-auto max-h-[380px] pr-1">
          <AnimatePresence initial={false}>
            {tactical_feed.map((card, idx) => (
              <motion.div
                key={`${card.timestamp_seconds ?? "current"}-${idx}`}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                className={`p-3.5 rounded-2xl border transition ${
                  idx === 0
                    ? "bg-gradient-to-br from-blue-50/70 via-indigo-50/40 to-white border-blue-200 shadow-xs"
                    : "bg-slate-50/70 border-slate-200/70 opacity-85"
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-1.5">
                    {card.key_player && (
                      <span className="text-xs font-extrabold text-slate-800">
                        {card.key_player}
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full">
                    {card.phase}
                  </span>
                </div>

                {/* What Happened */}
                <p className="text-xs font-bold text-slate-900 mb-1.5">
                  {card.what_happened}
                </p>

                {/* Why It Matters */}
                {card.why_it_matters && (
                  <div className="text-[11px] text-slate-600 mb-1.5 flex items-start gap-1.5">
                    <TrendingUp className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-slate-800">Impact:</strong>{" "}
                      {card.why_it_matters}
                    </span>
                  </div>
                )}

                {/* Tactical Counter-Move */}
                {card.counter_move && (
                  <div className="text-[11px] text-slate-600 flex items-start gap-1.5 bg-white/80 p-2 rounded-xl border border-slate-200/60">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-slate-800">Adjustment:</strong>{" "}
                      {card.counter_move}
                    </span>
                  </div>
                )}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>

      {/* =================================================================
          3. LIVE TELEMETRY & CHARTS (4 Columns)
         ================================================================= */}
      <div className={`${compact ? "lg:col-span-1" : "lg:col-span-4"} bg-white rounded-3xl border border-slate-200/90 p-4 shadow-[0_15px_40px_-15px_rgba(15,23,42,0.07)] flex flex-col justify-between`}>
        <div>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-violet-50 text-violet-600 flex items-center justify-center">
                <Activity className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Live Telemetry & Charts
                </h3>
                <p className="text-[11px] font-semibold text-slate-400">
                  Real-time tactical performance metrics
                </p>
              </div>
            </div>
          </div>

          {/* Top KPI Metric Cards */}
          <div className="grid grid-cols-2 gap-3 mb-5">
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {live_charts.primary_metric_label}
              </p>
              <p className="text-2xl font-extrabold text-slate-900 font-mono-num mt-0.5">
                {live_charts.primary_metric_value}%
              </p>
            </div>
            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {live_charts.secondary_metric_label}
              </p>
              <p className="text-2xl font-extrabold text-indigo-600 font-mono-num mt-0.5">
                {live_charts.secondary_metric_value}
              </p>
            </div>
          </div>

          {/* Live Horizontal Metric Bars */}
          <div className="space-y-3 mb-5">
            {live_charts.metrics.map((m) => (
              <div key={m.label}>
                <div className="flex justify-between text-xs font-bold text-slate-700 mb-1">
                  <span>{m.label}</span>
                  <span className="font-mono-num text-slate-900">{m.value}%</span>
                </div>
                <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${m.value}%` }}
                    transition={{ duration: 0.6 }}
                    className="h-full bg-gradient-to-r from-blue-600 to-indigo-600 rounded-full"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Attack / Scoring Zones Distribution */}
        <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800 mb-2.5">
            <Target className="w-3.5 h-3.5 text-blue-600" />
            Active Scoring & Attack Zones
          </div>
          <div className="grid grid-cols-3 gap-2">
            {live_charts.zones.map((z) => (
              <div
                key={z.zone}
                className="bg-white p-2.5 rounded-xl border border-slate-200/60 text-center"
              >
                <div className="text-sm font-extrabold text-slate-900 font-mono-num">
                  {z.pct}%
                </div>
                <div className="text-[10px] font-semibold text-slate-500 truncate mt-0.5">
                  {z.zone}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </motion.div>
  );
}
