from dataclasses import dataclass, field
import json
from pathlib import Path
import re
from typing import Any


@dataclass
class BroadcastBeat:
    beat_id: str
    sport: str
    start_seconds: float
    end_seconds: float
    segment_id: str
    original_commentary: str
    players: list[str] = field(default_factory=list)
    event: dict[str, Any] | None = None
    tactic: dict[str, Any] | None = None
    match_event: dict[str, Any] | None = None


# Cache of loaded timelines per sport: {"cricket": [BroadcastBeat, ...]}
_TIMELINES: dict[str, list[BroadcastBeat]] = {}
_TIMELINE_VERSIONS: dict[str, tuple] = {}


def _seconds(value: Any) -> float:
    """Accept seconds or common HH:MM:SS / MM:SS timestamps."""
    if isinstance(value, str) and ":" in value:
        try:
            parts = [float(part) for part in value.split(":")]
            total = 0.0
            for part in parts:
                total = total * 60 + part
            return total
        except ValueError:
            return 0.0
    try:
        return float(value)
    except (TypeError, ValueError):
        return 0.0


def _time_range(value: Any, default_start: float = 0.0) -> tuple[float, float | None]:
    if isinstance(value, dict):
        start = value.get("start_seconds", value.get("start", default_start))
        end = value.get("end_seconds", value.get("end"))
        return _seconds(start), None if end in (None, "end") else _seconds(end)
    if isinstance(value, str):
        matches = re.findall(r"\d{1,3}(?::\d{2}){1,2}|\bend\b", value, flags=re.IGNORECASE)
        if not matches:
            return default_start, None
        start = _seconds(matches[0])
        end = None if len(matches) < 2 or matches[1].lower() == "end" else _seconds(matches[1])
        return start, end
    return _seconds(value), None


def load_match_events(sport: str) -> list[dict[str, Any]]:
    """Load broad match ranges from event.json using each sport's current schema."""
    sport_dir = _sport_data_dir(sport)
    raw = _load_json_flexible(sport_dir, ["event.json", "events.json"])
    if isinstance(raw, list):
        rows = raw
    elif isinstance(raw, dict):
        rows = raw.get("events") or raw.get("match_events") or raw.get("timeline") or []
    else:
        rows = []

    normalized = []
    for index, row in enumerate(rows):
        if not isinstance(row, dict):
            continue
        start, end = _time_range(row.get("time_slot", row.get("time", row.get("timestamp"))))
        if end is not None and end <= start:
            continue
        normalized.append({
            "event_id": row.get("event_id") or f"MATCH_{index + 1:03d}",
            "start_seconds": start,
            "end_seconds": end,
            "title": row.get("title") or "Match phase",
            "description": row.get("description") or "",
            "priority": str(row.get("priority") or "medium").lower(),
        })
    normalized.sort(key=lambda item: item["start_seconds"])
    return normalized


def _find_data_dir() -> Path:
    """Checks both GamePulse/data and GamePulse/backend/data."""
    here = Path(__file__).resolve()
    candidates = [
        here.parent.parent.parent / "data",  # GamePulse/backend/data
        here.parent.parent.parent.parent / "data",  # GamePulse/data
    ]
    for c in candidates:
        if c.exists():
            return c
    return candidates[0]


def _sport_data_dir(sport: str) -> Path:
    sport_key = "kabaddi" if sport.lower() == "kabbadi" else sport.lower()
    data_root = _find_data_dir()
    sport_dir = data_root / sport_key
    if not sport_dir.exists() and sport_key == "kabaddi":
        sport_dir = data_root / "kabbadi"
    return sport_dir


def get_sport_data_version(sport: str) -> tuple:
    """File metadata used to invalidate cached timelines after JSON edits."""
    sport_dir = _sport_data_dir(sport)
    candidate_groups = (
        ("commentary.json", "commentry.json"),
        ("event.json", "events.json"),
        ("tactical.json", "tactics.json", "tactic.json"),
    )
    versions = []
    for names in candidate_groups:
        path = next((sport_dir / name for name in names if (sport_dir / name).exists()), None)
        if path is None:
            versions.append(None)
            continue
        stat = path.stat()
        versions.append((path.name, stat.st_mtime_ns, stat.st_size))
    return tuple(versions)


def _load_json_flexible(folder: Path, possible_names: list[str]) -> dict | list:
    for name in possible_names:
        p = folder / name
        if p.exists():
            with open(p, "r", encoding="utf-8") as f:
                return json.load(f)
    return {}


def load_sport_timeline(sport: str) -> list[BroadcastBeat]:
    sport_key = sport.lower()
    if sport_key == "kabbadi":
        sport_key = "kabaddi"

    sport_dir = _sport_data_dir(sport_key)
    data_version = get_sport_data_version(sport_key)
    if (
        sport_key in _TIMELINES
        and _TIMELINE_VERSIONS.get(sport_key) == data_version
    ):
        return _TIMELINES[sport_key]

    if not sport_dir.exists():
        print(f"[Commentary Loader] Warning: No data folder found at {sport_dir}")
        _TIMELINES[sport_key] = []
        _TIMELINE_VERSIONS[sport_key] = data_version
        return []

    # 1. Load all 3 JSONs (handles spelling variations like commentry.json / events.json)
    comm_data = _load_json_flexible(
        sport_dir, ["commentary.json", "commentry.json"]
    )
    events_data = _load_json_flexible(sport_dir, ["event.json", "events.json"])
    tactics_data = _load_json_flexible(
        sport_dir, ["tactical.json", "tactics.json", "tactic.json"]
    )

    segments = (
        comm_data.get("commentary_segments") or comm_data.get("transcript_segments", [])
        if isinstance(comm_data, dict)
        else []
    )
    events_list = (
        events_data.get("innings_events") or events_data.get("events") or []
        if isinstance(events_data, dict)
        else []
    )
    tactics_list = (
        tactics_data.get("tactics_timeline")
        or tactics_data.get("tactical_analysis")
        or tactics_data.get("tactical_analyses")
        or tactics_data.get("tactics")
        or []
        if isinstance(tactics_data, dict)
        else []
    )
    match_events = load_match_events(sport_key)

    def match_event_at(second: float) -> dict[str, Any] | None:
        return next(
            (
                item
                for item in match_events
                if item["start_seconds"] <= second
                and (item["end_seconds"] is None or second < item["end_seconds"])
            ),
            None,
        )

    # 2. Index Tactics by event_id and segment_id
    tactics_by_event: dict[str, dict] = {}
    tactics_by_segment: dict[str, list[dict]] = {}
    for raw_tac in tactics_list:
        nested_tactic = raw_tac.get("tactical_analysis")
        if not isinstance(nested_tactic, dict):
            nested_tactic = raw_tac.get("tactics")
        if isinstance(nested_tactic, dict):
            tac = {
                **nested_tactic,
                **{key: value for key, value in raw_tac.items() if key not in {"tactics", "tactical_analysis"}},
            }
        else:
            tac = raw_tac

        if not tac.get("event_summary"):
            insight = tac.get("tactical_insight") or {}
            if insight.get("what_happened"):
                tac["event_summary"] = insight["what_happened"]

        raw_timestamp = raw_tac.get("timestamp")
        if isinstance(raw_timestamp, dict):
            range_start = raw_timestamp.get("start_seconds", raw_timestamp.get("start"))
            range_end = raw_timestamp.get("end_seconds", raw_timestamp.get("end"))
        else:
            range_start = raw_tac.get("start_seconds")
            range_end = raw_tac.get("end_seconds")
        if range_start is not None and range_end is not None:
            parsed_start, parsed_end = _seconds(range_start), _seconds(range_end)
            if parsed_end > parsed_start:
                tac["_timestamp_range"] = (parsed_start, parsed_end)

        evidence = tac.get("evidence")
        seg_ids = evidence.get("commentary_segment_ids", []) if isinstance(evidence, dict) else []
        direct_segment_id = raw_tac.get("commentary_segment_id")
        if direct_segment_id and direct_segment_id not in seg_ids:
            seg_ids = [*seg_ids, direct_segment_id]
        event_ids = evidence.get("event_ids", []) if isinstance(evidence, dict) else []
        if tac.get("event_id"):
            event_ids = [tac["event_id"], *event_ids]
        for eid in event_ids:
            if eid:
                tactics_by_event[eid] = tac
        for seg_id in seg_ids:
            tactics_by_segment.setdefault(seg_id, []).append(tac)

    # 3. Index Events by commentary_segment_id
    events_by_segment: dict[str, list[dict]] = {}
    for evt in events_list:
        seg_ids = evt.get("source", {}).get("commentary_segment_ids", [])
        for seg_id in seg_ids:
            events_by_segment.setdefault(seg_id, []).append(evt)

    # 4. Build Timestamped Broadcast Beats
    beats: list[BroadcastBeat] = []
    for seg in segments:
        seg_id = seg.get("segment_id", "SEG")
        ts = seg.get("timestamp", {})
        start_s = _seconds(ts.get("start_seconds", ts.get("start", 0)))
        end_s = _seconds(ts.get("end_seconds", ts.get("end", start_s + 10)))
        orig_text = seg.get("original_commentary") or seg.get("original_transcript", "")
        raw_players = seg.get("players_mentioned", [])
        players = [
            player.get("player_name") or player.get("name") or ""
            if isinstance(player, dict) else str(player)
            for player in raw_players
        ]
        players = [player for player in players if player]

        embedded_event = seg.get("event")
        linked_events = (
            [embedded_event]
            if isinstance(embedded_event, dict)
            else events_by_segment.get(seg_id, [])
        )
        seg_tactics = tactics_by_segment.get(seg_id, [])
        if seg_tactics and any(tactic.get("commentary_segment_id") for tactic in seg_tactics):
            # Direct segment references in the current tactical timeline outrank
            # stale/legacy event-to-segment links from the event data.
            tactical_event_ids = {tactic.get("event_id") for tactic in seg_tactics}
            linked_events = [
                event
                for event in linked_events
                if event.get("event_id") in tactical_event_ids
            ]
        if not players and isinstance(embedded_event, dict):
            involved = embedded_event.get("players_involved", [])
            players = [
                player.get("player_name") or player.get("name") or ""
                if isinstance(player, dict) else str(player)
                for player in involved
            ]
            players = [player for player in players if player]

        if not linked_events:
            if seg_tactics:
                # If event records are absent, split the source segment evenly
                # across its linked tactical events so both use one time range.
                span = max(end_s - start_s, 0.1)
                step = span / len(seg_tactics)
                for idx, tactic in enumerate(seg_tactics):
                    event_ids = (tactic.get("evidence") or {}).get("event_ids", [])
                    event_id = tactic.get("event_id") or (event_ids[0] if event_ids else idx)
                    slot_start = round(start_s + idx * step, 3)
                    slot_end = end_s if idx == len(seg_tactics) - 1 else round(start_s + (idx + 1) * step, 3)
                    sub_start, sub_end = _tactic_interval(slot_start, slot_end, tactic)
                    beats.append(
                        BroadcastBeat(
                            beat_id=f"{seg_id}_{event_id}",
                            sport=sport_key,
                            start_seconds=sub_start,
                            end_seconds=sub_end,
                            segment_id=seg_id,
                            original_commentary=orig_text,
                            players=players,
                            event=None,
                            tactic=tactic,
                            match_event=match_event_at(sub_start),
                        )
                    )
            else:
                beats.append(
                    BroadcastBeat(
                        beat_id=f"{seg_id}_0",
                        sport=sport_key,
                        start_seconds=start_s,
                        end_seconds=end_s,
                        segment_id=seg_id,
                        original_commentary=orig_text,
                        players=players,
                        event=None,
                        tactic=None,
                        match_event=match_event_at(start_s),
                    )
                )
        else:
            # Subdivide the segment duration evenly across linked events (e.g., EVT_001, EVT_002)
            span = max(end_s - start_s, 0.1)
            step = span / len(linked_events)
            for idx, evt in enumerate(linked_events):
                eid = evt.get("event_id", f"{idx}")
                matched_tactic = tactics_by_event.get(eid)
                tactic_segment_id = (matched_tactic or {}).get("commentary_segment_id")
                if tactic_segment_id and tactic_segment_id != seg_id:
                    matched_tactic = None
                slot_start = round(start_s + idx * step, 3)
                slot_end = end_s if idx == len(linked_events) - 1 else round(start_s + (idx + 1) * step, 3)
                sub_start, sub_end = _tactic_interval(slot_start, slot_end, matched_tactic)
                beats.append(
                    BroadcastBeat(
                        beat_id=f"{seg_id}_{eid}",
                        sport=sport_key,
                        start_seconds=sub_start,
                        end_seconds=sub_end,
                        segment_id=seg_id,
                        original_commentary=orig_text,
                        players=players,
                        event=evt,
                        tactic=matched_tactic,
                        match_event=match_event_at(sub_start),
                    )
                )

    beats.sort(key=lambda b: b.start_seconds)
    _TIMELINES[sport_key] = beats
    _TIMELINE_VERSIONS[sport_key] = data_version
    print(f"[Commentary Loader] Loaded {len(beats)} broadcast beats for '{sport_key}'")
    return beats


def get_active_beat(sport: str, current_seconds: float) -> BroadcastBeat | None:
    """Returns the beat matching the current video playback timestamp."""
    beats = load_sport_timeline(sport)
    for beat in beats:
        # Trigger within [start_seconds, end_seconds]
        if beat.start_seconds <= current_seconds < beat.end_seconds:
            return beat
    return None


def _tactic_interval(
    start_seconds: float,
    end_seconds: float,
    tactic: dict[str, Any] | None,
) -> tuple[float, float]:
    """Prefer explicit tactic times; subdivide broad segment ranges by event slot."""
    explicit = (tactic or {}).get("_timestamp_range")
    if not explicit:
        return start_seconds, end_seconds

    explicit_start, explicit_end = explicit
    if explicit_start <= start_seconds and explicit_end >= end_seconds:
        return start_seconds, end_seconds
    return explicit_start, explicit_end
