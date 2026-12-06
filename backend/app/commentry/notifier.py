from bisect import bisect_left, bisect_right
from dataclasses import asdict, dataclass, field
import heapq
from pathlib import Path
import struct
import time
from typing import Any

from app.commentry.loader import (
    _find_data_dir,
    _load_json_flexible,
    get_sport_data_version,
    load_match_events,
)

# Stream ID mapping matching main.py /api/streams
SPORT_TO_STREAM = {
    "cricket": {
        "stream_id": 0,
        "title": "India vs Australia - World Series",
        "category": "CRICKET",
        "file": "Cricket.mp4",
    },
    "football": {
        "stream_id": 1,
        "title": "Champions League Final - Live Coverage",
        "category": "FOOTBALL",
        "file": "Football.mp4",
    },
    "kabaddi": {
        "stream_id": 2,
        "title": "Pro Kabaddi League - Grand Finale",
        "category": "KABBADI",
        "file": "Kabbadi.mp4",
    },
}

# Base Excitement Scores (0 - 100) per Event Type across all 3 sports
EVENT_SCORE_WEIGHTS = {
    # Football
    "goal": (99, "high"),
    "penalty": (95, "high"),
    "foul": (88, "high"),
    "injury": (55, "medium"),
    "pass": (28, "low"),
    # Cricket
    "match_result": (98, "high"),
    "wicket": (94, "high"),
    "boundary_six": (89, "high"),
    "boundary_four": (74, "medium"),
    "double": (42, "low"),
    "single": (32, "low"),
    # Kabaddi
    "all_out": (97, "high"),
    "super_raid": (93, "high"),
    "raid": (91, "high"),  # When super_raid=True in EVT_001
    "super_tackle": (90, "high"),
    "award_ceremony": (86, "high"),
    "tackle": (64, "medium"),
    "bonus_point": (45, "low"),
}


@dataclass(order=True)
class NormalizedEvent:
    video_time_seconds: float
    excitement_score: int = field(compare=False)
    priority: str = field(compare=False)  # "high" | "medium" | "low"
    sport: str = field(compare=False)
    stream_id: int = field(compare=False)
    event_id: str = field(compare=False)
    event_type: str = field(compare=False)
    title: str = field(compare=False)
    body: str = field(compare=False)
    video_time_str: str = field(compare=False)
    players: list[str] = field(default_factory=list, compare=False)
    end_video_time_seconds: float | None = field(default=None, compare=False)
    is_match_phase: bool = field(default=False, compare=False)


# Global caches
_SPORT_EVENTS: dict[str, list[NormalizedEvent]] = {}
_SPORT_TIMES: dict[str, list[float]] = {}
_VIDEO_DURATIONS: dict[str, float] = {}
_DATA_VERSIONS: dict[str, tuple] = {}
_STREAMS_START_EPOCH: float = time.time()


def set_streams_start_time(epoch: float):
    global _STREAMS_START_EPOCH
    _STREAMS_START_EPOCH = epoch


def _format_mm_ss(seconds: float) -> str:
    m, s = divmod(int(seconds), 60)
    return f"{m:02d}:{s:02d}"


def _read_mp4_duration(mp4_path: Path, fallback: float = 600.0) -> float:
    """Pure-Python MP4 header parser to get exact video loop duration in milliseconds."""
    try:
        with open(mp4_path, "rb") as f:
            data = f.read(2 * 1024 * 1024)  # Read first 2MB
        idx = data.find(b"mvhd")
        if idx == -1:
            return fallback
        version = data[idx + 4]
        if version == 0:
            timescale, duration = struct.unpack(
                ">II", data[idx + 16 : idx + 24]
            )
        else:
            timescale, duration = struct.unpack(
                ">IQ", data[idx + 24 : idx + 36]
            )
        if timescale > 0:
            return round(duration / timescale, 3)
    except Exception:
        pass
    return fallback


def _get_video_duration(sport: str) -> float:
    if sport in _VIDEO_DURATIONS:
        return _VIDEO_DURATIONS[sport]

    here = Path(__file__).resolve()
    videos_dir = here.parent.parent.parent.parent / "videos"
    filename = SPORT_TO_STREAM[sport]["file"]
    fallback_map = {"cricket": 542.65, "football": 360.0, "kabaddi": 720.0}
    dur = _read_mp4_duration(videos_dir / filename, fallback_map[sport])
    _VIDEO_DURATIONS[sport] = dur
    return dur


# =====================================================================
# 1. NORMALIZATION PIPELINE FOR ALL 3 SPORTS
# =====================================================================
def _normalize_match_phase_events(sport: str, stream_id: int) -> list[NormalizedEvent]:
    normalized = []
    for index, item in enumerate(load_match_events(sport)):
        priority = item["priority"]
        score = {"high": 68, "medium": 50, "low": 35}.get(priority, 50)
        start = item["start_seconds"]
        normalized.append(
            NormalizedEvent(
                video_time_seconds=start,
                excitement_score=score,
                priority=priority,
                sport=sport,
                stream_id=stream_id,
                event_id=item["event_id"] or f"MATCH_{index + 1:03d}",
                event_type="match_phase",
                title=item["title"],
                body=item["description"],
                video_time_str=_format_mm_ss(start),
                end_video_time_seconds=item["end_seconds"],
                is_match_phase=True,
            )
        )
    return normalized


def _normalize_cricket_events(sport_dir: Path) -> list[NormalizedEvent]:
    comm = _load_json_flexible(sport_dir, ["commentary.json", "commentry.json"])
    evts = _load_json_flexible(sport_dir, ["event.json", "events.json"])

    # Map segment_id -> (start_seconds, end_seconds)
    seg_map: dict[str, tuple[float, float]] = {}
    for seg in (
        comm.get("commentary_segments", []) if isinstance(comm, dict) else []
    ):
        sid = seg.get("segment_id")
        ts = seg.get("timestamp", {})
        if sid:
            seg_map[sid] = (
                float(ts.get("start_seconds", 0)),
                float(ts.get("end_seconds", 20)),
            )

    raw_list = (
        (evts.get("innings_events") or []) if isinstance(evts, dict) else []
    )
    if not raw_list:
        return _normalize_match_phase_events("cricket", 0)
    # Count how many events share the same commentary segment so we can space their timestamps
    seg_groups: dict[str, list[dict]] = {}
    for e in raw_list:
        sids = (e.get("source") or {}).get("commentary_segment_ids") or []
        primary_sid = sids[0] if sids else "UNKNOWN"
        seg_groups.setdefault(primary_sid, []).append(e)

    normalized: list[NormalizedEvent] = []
    for sid, group in seg_groups.items():
        start_s, end_s = seg_map.get(sid, (10.0, 25.0))
        span = max(end_s - start_s, 4.0)
        step = span / max(len(group), 1)

        for idx, e in enumerate(group):
            t_sec = round(start_s + idx * step, 1)
            etype = e.get("event_type") or "play"
            base_score, priority = EVENT_SCORE_WEIGHTS.get(
                etype, (40, "low")
            )

            batter = e.get("batter") or "Batter"
            wicket = e.get("wicket") or {}
            shot = e.get("shot") or {}
            runs = (e.get("runs") or {}).get("total_runs")

            # Construct human-friendly notification title & body
            if etype == "wicket" or wicket.get("is_wicket"):
                dismissed = wicket.get("dismissed_player") or batter
                dtype = wicket.get("dismissal_type") or "out"
                fielder = wicket.get("fielder")
                via = f" caught by {fielder}" if fielder else f" ({dtype})"
                title = f"WICKET! {dismissed} Departs"
                body = f"{dismissed} is dismissed{via} in a huge moment!"
            elif etype == "boundary_six":
                title = f"MAXIMUM SIX! {batter}"
                body = f"{batter} launches a massive 6 into the crowd!"
            elif etype == "boundary_four":
                s_type = shot.get("shot_type") or "stroke"
                s_dir = shot.get("shot_direction") or "to the fence"
                title = f"FOUR! {batter}"
                body = f"{batter} hits a crisp {s_type} {s_dir} for 4 runs."
            elif etype == "match_result":
                title = "MATCH FINALE! Championship Moment"
                body = "The winning runs are hit as the stadium erupts!"
            else:
                title = f"Cricket Update: {batter}"
                body = f"{batter} rotates strike for {runs or 1} run(s)."

            players = [p for p in [batter, wicket.get("fielder")] if p]
            normalized.append(
                NormalizedEvent(
                    video_time_seconds=t_sec,
                    excitement_score=base_score,
                    priority=priority,
                    sport="cricket",
                    stream_id=0,
                    event_id=e.get("event_id", "EVT"),
                    event_type=etype,
                    title=title,
                    body=body,
                    video_time_str=_format_mm_ss(t_sec),
                    players=players,
                )
            )

    normalized.sort()
    return normalized


def _normalize_notification_events(
    sport: str, stream_id: int, sport_dir: Path
) -> list[NormalizedEvent]:
    """Normalizes Football and Kabaddi event.json files."""
    evts = _load_json_flexible(sport_dir, ["event.json", "events.json"])
    raw_list = (
        (evts.get("notifications") or []) if isinstance(evts, dict) else []
    )
    if not raw_list:
        return _normalize_match_phase_events(sport, stream_id)

    normalized: list[NormalizedEvent] = []
    for item in raw_list:
        t_sec = float(item.get("video_time_seconds", 0))
        etype = (item.get("event_type") or "play").lower()
        default_score, default_prio = EVENT_SCORE_WEIGHTS.get(
            etype, (50, "medium")
        )

        # Respect explicit priority from JSON
        prio = (item.get("priority") or default_prio).lower()
        score = default_score
        if prio == "high" and score < 85:
            score = 88
        elif prio == "low" and score > 50:
            score = 40

        normalized.append(
            NormalizedEvent(
                video_time_seconds=t_sec,
                excitement_score=score,
                priority=prio,
                sport=sport,
                stream_id=stream_id,
                event_id=item.get("event_id", "EVT"),
                event_type=etype,
                title=item.get("title") or etype.upper(),
                body=item.get("body") or "",
                video_time_str=item.get("video_time") or _format_mm_ss(t_sec),
                players=item.get("players") or [],
            )
        )

    normalized.sort()
    return normalized


def ensure_all_sports_loaded():
    sports = ("cricket", "football", "kabaddi")
    versions = {sport: get_sport_data_version(sport) for sport in sports}
    if len(_SPORT_EVENTS) == 3 and all(
        _DATA_VERSIONS.get(sport) == versions[sport] for sport in sports
    ):
        return

    data_root = _find_data_dir()

    # 1. Cricket
    c_events = _normalize_cricket_events(data_root / "cricket")
    _SPORT_EVENTS["cricket"] = c_events
    _SPORT_TIMES["cricket"] = [e.video_time_seconds for e in c_events]
    _DATA_VERSIONS["cricket"] = versions["cricket"]

    # 2. Football
    f_events = _normalize_notification_events(
        "football", 1, data_root / "football"
    )
    _SPORT_EVENTS["football"] = f_events
    _SPORT_TIMES["football"] = [e.video_time_seconds for e in f_events]
    _DATA_VERSIONS["football"] = versions["football"]

    # 3. Kabaddi (check both kabaddi and kabbadi folders)
    k_dir = data_root / "kabaddi"
    if not k_dir.exists():
        k_dir = data_root / "kabbadi"
    k_events = _normalize_notification_events("kabaddi", 2, k_dir)
    _SPORT_EVENTS["kabaddi"] = k_events
    _SPORT_TIMES["kabaddi"] = [e.video_time_seconds for e in k_events]
    _DATA_VERSIONS["kabaddi"] = versions["kabaddi"]


# =====================================================================
# 2. BINARY SEARCH + MAX-HEAP CLASH & RECOMMENDATION ENGINE
# =====================================================================
def _query_window_bisect(
    sport: str, start_t: float, end_t: float
) -> list[NormalizedEvent]:
    """O(log N) binary search for events within [start_t, end_t]."""
    times = _SPORT_TIMES.get(sport, [])
    events = _SPORT_EVENTS.get(sport, [])
    if not times:
        return []

    left = bisect_left(times, start_t)
    right = bisect_right(times, end_t)
    return events[left:right]


def get_synchronized_clash_state(
    current_sport: str | None = None,
    override_times: dict[str, float] | None = None,
) -> dict[str, Any]:
    """
    Processes all 3 sports simultaneously at the exact server instant.
    Uses a Max-Heap Priority Queue to rank excitement and detect clashes.
    """
    ensure_all_sports_loaded()
    now = time.time()
    elapsed = max(0.0, now - _STREAMS_START_EPOCH)

    sport_states: dict[str, dict] = {}
    max_heap: list[tuple[float, int, dict]] = []
    active_high_alerts: list[dict] = []

    for idx, sport in enumerate(["cricket", "football", "kabaddi"]):
        duration = _get_video_duration(sport)
        if override_times and sport in override_times:
            curr_t = float(override_times[sport]) % duration
        else:
            curr_t = round(elapsed % duration, 2)

        # A. Active Window: Happened in the last 9 seconds or next 2 seconds
        recent_events = [
            event
            for event in _query_window_bisect(sport, curr_t - 9.0, curr_t + 2.0)
            if not event.is_match_phase
        ]
        active_phases = [
            event
            for event in _SPORT_EVENTS[sport]
            if event.is_match_phase
            and event.video_time_seconds <= curr_t
            and (event.end_video_time_seconds is None or curr_t < event.end_video_time_seconds)
        ]
        active_evts = [*recent_events, *active_phases]

        # B. Lookahead Pre-Alert Window: Happening in [curr_t + 2s, curr_t + 14s]
        upcoming_evts = _query_window_bisect(
            sport, curr_t + 2.1, curr_t + 14.0
        )
        upcoming_high = [
            e for e in upcoming_evts
            if e.priority == "high" and not e.is_match_phase
        ]

        # C. Next event in timeline (for countdown)
        all_future = [
            event for event in _query_window_bisect(sport, curr_t, duration)
            if event.video_time_seconds >= curr_t
        ]
        next_evt = all_future[0] if all_future else (
            _SPORT_EVENTS[sport][0] if _SPORT_EVENTS[sport] else None
        )

        # Calculate Real-Time Excitement Score for this Sport
        live_score = 25.0  # Baseline broadcast excitement
        headline_event: NormalizedEvent | None = None
        event_status = "steady_play"

        if active_evts:
            # Pick highest excitement event currently active
            best_active = max(active_evts, key=lambda e: e.excitement_score)
            headline_event = best_active
            if best_active.is_match_phase:
                event_status = "match_phase"
            else:
                # Slight decay based on how many seconds ago the point event triggered
                age = max(0.0, curr_t - best_active.video_time_seconds)
                decay = min(age * 1.5, 12.0)
                live_score = round(best_active.excitement_score - decay, 1)
                event_status = "happening_now"

            if best_active.priority == "high" and not best_active.is_match_phase:
                active_high_alerts.append(
                    {
                        **asdict(best_active),
                        "alert_type": "HAPPENING_NOW",
                        "seconds_ago": round(age, 1),
                    }
                )

        elif upcoming_high:
            # Pre-alert boost! High-priority event is seconds away
            soonest = upcoming_high[0]
            headline_event = soonest
            eta = round(soonest.video_time_seconds - curr_t, 1)
            live_score = round(soonest.excitement_score - 6.0, 1)
            event_status = f"upcoming_in_{int(eta)}s"

            active_high_alerts.append(
                {
                    **asdict(soonest),
                    "alert_type": "UPCOMING_HIGH_PRIORITY",
                    "eta_seconds": eta,
                }
            )

        stream_meta = SPORT_TO_STREAM[sport]
        state_payload = {
            "sport": sport,
            "stream_id": stream_meta["stream_id"],
            "stream_title": stream_meta["title"],
            "category": stream_meta["category"],
            "current_video_seconds": curr_t,
            "current_video_time": _format_mm_ss(curr_t),
            "duration_seconds": duration,
            "live_excitement_score": live_score,
            "status": event_status,
            "headline_event": asdict(headline_event) if headline_event else None,
            "next_event": asdict(next_evt) if next_evt else None,
        }
        sport_states[sport] = state_payload

        # Push into Max-Heap (negate score because Python heapq is a min-heap)
        heapq.heappush(max_heap, (-live_score, idx, state_payload))

    # Pop the #1 Best Watch Choice from the Max-Heap
    _, _, best_choice = heapq.heappop(max_heap)

    # Sort all high-priority alerts by excitement_score descending
    active_high_alerts.sort(key=lambda x: x["excitement_score"], reverse=True)

    # Determine if user should switch streams due to a Clash
    norm_curr = (
        "kabaddi"
        if (current_sport or "").lower() == "kabbadi"
        else (current_sport or "").lower()
    )
    should_switch = False
    switch_reason = None

    if best_choice["headline_event"]:
        ev = best_choice["headline_event"]
        if not norm_curr or norm_curr != best_choice["sport"]:
            if ev["priority"] == "high" or best_choice["live_excitement_score"] >= 70:
                should_switch = True
                prefix = (
                    "🔥 HAPPENING NOW"
                    if best_choice["status"] == "happening_now"
                    else "⚡ STARTING IN SECONDS"
                )
                switch_reason = (
                    f"{prefix} in {best_choice['category']}: {ev['title']} — {ev['body']}"
                )

    return {
        "server_timestamp": now,
        "recommended_stream": {
            "sport": best_choice["sport"],
            "stream_id": best_choice["stream_id"],
            "category": best_choice["category"],
            "stream_title": best_choice["stream_title"],
            "excitement_score": best_choice["live_excitement_score"],
            "should_switch": should_switch,
            "reason": switch_reason
            or f"{best_choice['category']} currently has the highest action momentum ({best_choice['live_excitement_score']}/100).",
            "headline_event": best_choice["headline_event"],
        },
        "high_priority_notifications": active_high_alerts,
        "all_streams_status": sport_states,
    }


def get_all_normalized_timelines() -> dict[str, Any]:
    ensure_all_sports_loaded()
    return {
        sport: [asdict(e) for e in evts]
        for sport, evts in _SPORT_EVENTS.items()
    }
