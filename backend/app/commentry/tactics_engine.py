from typing import Any
from app.commentry.loader import (
    _find_data_dir,
    _load_json_flexible,
    get_sport_data_version,
    load_match_events,
    load_sport_timeline,
    _seconds,
)

# Cache raw JSON bundles per sport
_RAW_CACHE: dict[str, dict[str, Any]] = {}


def _load_sport_bundle(sport: str) -> dict[str, Any]:
    sport_key = "kabaddi" if sport.lower() == "kabbadi" else sport.lower()
    data_version = get_sport_data_version(sport_key)
    cached = _RAW_CACHE.get(sport_key)
    if cached and cached.get("_data_version") == data_version:
        return cached

    data_root = _find_data_dir()
    sport_dir = data_root / sport_key
    if not sport_dir.exists() and sport_key == "kabaddi":
        sport_dir = data_root / "kabbadi"

    tactics = _load_json_flexible(
        sport_dir, ["tactical.json", "tactics.json", "tactic.json"]
    )
    enriched_tactics = []
    raw_timeline = (
        tactics.get("tactics_timeline")
        or tactics.get("tactical_analysis")
        or tactics.get("tactical_analyses")
        or tactics.get("tactics")
        or []
        if isinstance(tactics, dict)
        else []
    )
    direct_event_ids = set()
    for raw_item in raw_timeline:
        nested = raw_item.get("tactical_analysis")
        if not isinstance(nested, dict):
            nested = raw_item.get("tactics")
        item = (
            {
                **nested,
                **{
                    key: value
                    for key, value in raw_item.items()
                    if key not in {"tactics", "tactical_analysis"}
                },
            }
            if isinstance(nested, dict)
            else dict(raw_item)
        )
        timestamp = raw_item.get("timestamp")
        if isinstance(timestamp, dict):
            start = timestamp.get("start_seconds", timestamp.get("start"))
            end = timestamp.get("end_seconds", timestamp.get("end"))
        else:
            start = raw_item.get("start_seconds")
            end = raw_item.get("end_seconds")
        if start is None or end is None:
            continue
        start_seconds, end_seconds = _seconds(start), _seconds(end)
        if end_seconds <= start_seconds:
            continue
        item["timestamp_seconds"] = start_seconds
        item["end_seconds"] = end_seconds
        item["_timestamp_range"] = (start_seconds, end_seconds)
        if not item.get("event_summary"):
            insight = item.get("tactical_insight") or {}
            item["event_summary"] = insight.get("what_happened") or "Tactical moment"
        enriched_tactics.append(item)
        if item.get("event_id"):
            direct_event_ids.add(item["event_id"])

    # Keep legacy event-linked tactics too, while preferring the source's own
    # timestamped entries whenever both representations are present.
    for beat in load_sport_timeline(sport_key):
        if not beat.tactic:
            continue
        if beat.tactic.get("event_id") in direct_event_ids:
            continue
        linked_event = beat.event or {}
        enriched_tactics.append(
            {
                **beat.tactic,
                "event_id": beat.tactic.get("event_id")
                or linked_event.get("event_id")
                or beat.beat_id,
                "timestamp_seconds": beat.start_seconds,
                "end_seconds": beat.end_seconds,
                "segment_id": beat.segment_id,
                "linked_event": linked_event,
                "match_event": beat.match_event,
            }
        )

    enriched_tactics.sort(key=lambda item: item["timestamp_seconds"])

    bundle = {
        "sport": sport_key,
        "tactical_timeline": enriched_tactics,
        "_data_version": data_version,
        "phase_analysis": (
            tactics.get("phase_analysis") or tactics.get("phase_tactics", [])
            if isinstance(tactics, dict)
            else []
        ),
        "overall_match_analysis": (
            tactics.get("overall_match_analysis") or tactics.get("overall", {})
            if isinstance(tactics, dict)
            else {}
        ),
    }
    _RAW_CACHE[sport_key] = bundle
    return bundle


def get_recent_match_context(
    sport: str, current_seconds: float, lookback_seconds: float = 60.0
) -> dict[str, Any]:
    """Return only timestamped match context up to the visible video position."""
    sport_key = "kabaddi" if sport.lower() == "kabbadi" else sport.lower()
    current = max(0.0, float(current_seconds))
    window_start = max(0.0, current - max(1.0, lookback_seconds))

    commentary = []
    for beat in load_sport_timeline(sport_key):
        # Only use completed transcript segments so their text cannot describe
        # an event that occurs later than the frame currently on screen.
        if (
            beat.start_seconds <= current
            and beat.end_seconds <= current
            and beat.end_seconds >= window_start
            and beat.original_commentary
        ):
            commentary.append(
                {
                    "start_seconds": beat.start_seconds,
                    "end_seconds": beat.end_seconds,
                    "text": beat.original_commentary[:900],
                }
            )

    match_events = [
        {
            "start_seconds": event["start_seconds"],
            "end_seconds": event["end_seconds"],
            "title": event["title"],
            "description": event["description"][:700],
        }
        for event in load_match_events(sport_key)
        if event["end_seconds"] is not None
        and window_start <= event["end_seconds"] <= current
    ]

    tactics = _load_sport_bundle(sport_key)["tactical_timeline"]
    started_tactics = [
        item for item in tactics if item["timestamp_seconds"] <= current
    ]
    recent_tactics = [
        item for item in started_tactics
        if item["timestamp_seconds"] >= window_start
    ]

    def tactical_summary(item):
        insight = item.get("tactical_insight") or {}
        context = item.get("match_context") or {}
        batting = item.get("batting_analysis") or {}
        bowling = item.get("bowling_analysis") or {}
        attacking = item.get("attacking_analysis") or {}
        summary = (
            item.get("event_summary")
            or insight.get("what_happened")
            or item.get("description")
            or "Tactical moment"
        )
        details = [
            insight.get("why_it_matters"),
            insight.get("what_could_be_done_differently"),
            item.get("tactical_recommendation"),
            batting.get("technique"),
            batting.get("decision"),
            bowling.get("delivery_strategy"),
            attacking.get("attacking_pattern"),
        ]
        return {
            "timestamp_seconds": item["timestamp_seconds"],
            "end_seconds": item["end_seconds"],
            "phase": item.get("phase") or context.get("phase"),
            "summary": str(summary)[:600],
            "details": [str(detail)[:300] for detail in details if detail],
        }

    latest_tactic = started_tactics[-1] if started_tactics else None
    latest_in_window = recent_tactics[-1] if recent_tactics else None
    carried_tactic = (
        tactical_summary(latest_tactic)
        if latest_tactic
        and (not latest_in_window or latest_tactic["timestamp_seconds"] < window_start)
        else None
    )

    return {
        "sport": sport_key,
        "video_time_seconds": round(current, 2),
        "window_start_seconds": round(window_start, 2),
        "lookback_seconds": 60,
        "commentary": commentary[-8:],
        "match_events": match_events[-6:],
        "tactical_moments": [tactical_summary(item) for item in recent_tactics[-8:]],
        "carried_forward_tactic": carried_tactic,
    }


# =====================================================================
# 1. LIVE TACTICAL MAP GENERATOR (Cricket Oval, Football Pitch, Kabaddi Mat)
# =====================================================================
def _build_cricket_map(active_item: dict) -> dict:
    """Generates 2D Cricket Oval positions, shot vectors, and fielding zones (0-100 scale)."""
    text_blob = (
        str(active_item.get("event_summary", ""))
        + " "
        + str(active_item.get("fielding_analysis", {}))
        + " "
        + str(active_item.get("batting_analysis", {}))
    ).lower()

    batter_name = (
        (active_item.get("batting_analysis") or {}).get("player")
        or (active_item.get("linked_event") or {}).get("batter")
        or "Striker"
    )
    bowler_name = (active_item.get("bowling_analysis") or {}).get(
        "player"
    ) or "Bowler"

    # Base Powerplay / Standard Field Coordinates (0-100 x,y on Oval)
    players = [
        {
            "id": "batter",
            "label": batter_name,
            "role": "attack",
            "x": 50,
            "y": 42,
        },
        {
            "id": "non_striker",
            "label": "Non-Striker",
            "role": "attack",
            "x": 53,
            "y": 58,
        },
        {
            "id": "bowler",
            "label": bowler_name,
            "role": "defense",
            "x": 50,
            "y": 62,
        },
        {"id": "wk", "label": "WK", "role": "defense", "x": 50, "y": 33},
        {"id": "slip", "label": "Slip", "role": "defense", "x": 43, "y": 35},
        {"id": "mid_on", "label": "Mid-On", "role": "defense", "x": 38, "y": 64},
        {
            "id": "mid_off",
            "label": "Mid-Off",
            "role": "defense",
            "x": 62,
            "y": 64,
        },
        {"id": "point", "label": "Point", "role": "defense", "x": 72, "y": 43},
        {
            "id": "square_leg",
            "label": "Sq Leg",
            "role": "defense",
            "x": 28,
            "y": 43,
        },
        {
            "id": "third_man",
            "label": "Third Man",
            "role": "defense",
            "x": 78,
            "y": 22,
        },
        {
            "id": "deep_mid",
            "label": "Deep Mid",
            "role": "defense",
            "x": 18,
            "y": 68,
        },
    ]

    # Dynamic Shot / Wicket Vector Arrows & Target Zones
    arrows = [
        # Bowler delivery line
        {
            "from": [50, 58],
            "to": [50, 43],
            "type": "delivery",
            "label": "Delivery",
        }
    ]
    highlight_zone = {
        "x": 50,
        "y": 82,
        "r": 16,
        "label": "Straight Boundary Space",
    }

    if "mid-on" in text_blob or "caught" in text_blob:
        arrows.append(
            {
                "from": [50, 42],
                "to": [38, 64],
                "type": "wicket",
                "label": "Caught at Mid-On",
            }
        )
        highlight_zone = {
            "x": 38,
            "y": 64,
            "r": 12,
            "label": "Close Catching Trap",
        }
    elif "inside edge" in text_blob or "bowled" in text_blob:
        arrows.append(
            {
                "from": [50, 42],
                "to": [50, 38],
                "type": "wicket",
                "label": "Inside Edge -> Stumps",
            }
        )
        highlight_zone = {
            "x": 50,
            "y": 40,
            "r": 10,
            "label": "Good Length Stump Channel",
        }
    elif "six" in text_blob or "lofted" in text_blob:
        arrows.append(
            {
                "from": [50, 42],
                "to": [20, 78],
                "type": "boundary_six",
                "label": "Lofted Six (Crowd)",
            }
        )
        highlight_zone = {"x": 22, "y": 76, "r": 15, "label": "Slot Arc Zone"}
    elif "zampa" in text_blob or "spin" in text_blob:
        arrows.append(
            {
                "from": [50, 42],
                "to": [66, 46],
                "type": "wicket",
                "label": "Leading Edge / Spin Trap",
            }
        )
        highlight_zone = {
            "x": 64,
            "y": 46,
            "r": 13,
            "label": "Spin Deception Zone",
        }
    else:
        # Default Front-foot drive down the ground
        arrows.append(
            {
                "from": [50, 42],
                "to": [48, 88],
                "type": "boundary_four",
                "label": "Front-Foot Drive (4)",
            }
        )

    return {
        "surface": "cricket_oval",
        "formation_name": (active_item.get("match_context") or {})
        .get("phase", "Powerplay")
        .title()
        + " Field Setup",
        "players": players,
        "arrows": arrows,
        "highlight_zone": highlight_zone,
    }


def _build_football_map(active_item: dict) -> dict:
    """Generates 2D Football Pitch formation, passing lanes, and pressing zones."""
    summary = str(active_item.get("event_summary", "")).lower()
    is_goal_or_shot = any(
        k in summary for k in ["goal", "shot", "score", "box", "penalty"]
    )

    players = [
        {"id": "gk", "label": "GK", "role": "attack", "x": 8, "y": 50},
        {"id": "lb", "label": "LB", "role": "attack", "x": 28, "y": 18},
        {"id": "cb1", "label": "CB", "role": "attack", "x": 24, "y": 38},
        {"id": "cb2", "label": "CB", "role": "attack", "x": 24, "y": 62},
        {"id": "rb", "label": "RB", "role": "attack", "x": 28, "y": 82},
        {"id": "cm1", "label": "CDM", "role": "attack", "x": 45, "y": 50},
        {"id": "cm2", "label": "LCM", "role": "attack", "x": 56, "y": 30},
        {"id": "cm3", "label": "RCM", "role": "attack", "x": 56, "y": 70},
        {"id": "lw", "label": "LW", "role": "attack", "x": 76, "y": 20},
        {"id": "st", "label": "ST", "role": "attack", "x": 82, "y": 50},
        {"id": "rw", "label": "RW", "role": "attack", "x": 76, "y": 80},
        # Key Defenders
        {"id": "d1", "label": "DEF", "role": "defense", "x": 84, "y": 38},
        {"id": "d2", "label": "DEF", "role": "defense", "x": 84, "y": 62},
        {"id": "dgk", "label": "GK", "role": "defense", "x": 95, "y": 50},
    ]

    arrows = [
        {
            "from": [56, 30],
            "to": [76, 20],
            "type": "pass",
            "label": "Progressive Pass",
        },
        {
            "from": [76, 20],
            "to": [82, 50],
            "type": "pass",
            "label": "Cutback into Box",
        },
    ]
    if is_goal_or_shot:
        arrows.append(
            {
                "from": [82, 50],
                "to": [96, 46],
                "type": "boundary_six",
                "label": "Shot on Target",
            }
        )

    return {
        "surface": "football_pitch",
        "formation_name": "4-3-3 High Press Transition",
        "players": players,
        "arrows": arrows,
        "highlight_zone": {
            "x": 82,
            "y": 50,
            "r": 16,
            "label": "High xG Half-Space",
        },
    }


def _build_kabaddi_map(active_item: dict) -> dict:
    """Generates 2D Kabaddi Mat (Raider path vs 7-Defender Chain)."""
    summary = str(active_item.get("event_summary", "")).lower()
    is_tackle = "tackle" in summary or "caught" in summary or "out" in summary

    players = [
        {"id": "raider", "label": "Raider", "role": "attack", "x": 48, "y": 50},
        {
            "id": "lc",
            "label": "L Corner",
            "role": "defense",
            "x": 72,
            "y": 18,
        },
        {"id": "lin", "label": "L In", "role": "defense", "x": 76, "y": 30},
        {
            "id": "lcov",
            "label": "L Cover",
            "role": "defense",
            "x": 80,
            "y": 42,
        },
        {
            "id": "ctr",
            "label": "Center",
            "role": "defense",
            "x": 82,
            "y": 50,
        },
        {
            "id": "rcov",
            "label": "R Cover",
            "role": "defense",
            "x": 80,
            "y": 58,
        },
        {"id": "rin", "label": "R In", "role": "defense", "x": 76, "y": 70},
        {
            "id": "rc",
            "label": "R Corner",
            "role": "defense",
            "x": 72,
            "y": 82,
        },
    ]

    arrows = [
        {
            "from": [30, 50],
            "to": [74, 32],
            "type": "delivery",
            "label": "Raid Entry",
        },
    ]
    if is_tackle:
        arrows.append(
            {
                "from": [80, 42],
                "to": [70, 35],
                "type": "wicket",
                "label": "Chain Tackle Lock",
            }
        )
    else:
        arrows.append(
            {
                "from": [74, 32],
                "to": [45, 50],
                "type": "boundary_four",
                "label": "Escape to Midline",
            }
        )

    return {
        "surface": "kabaddi_mat",
        "formation_name": "2-1-2-2 Seven-Defender Chain",
        "players": players,
        "arrows": arrows,
        "highlight_zone": {
            "x": 76,
            "y": 36,
            "r": 14,
            "label": "Bonus & Baulk Trap Zone",
        },
    }


# =====================================================================
# 2. MAIN SNAPSHOT ASSEMBLER (Map + Feed + Charts at Timestamp T)
# =====================================================================
def get_live_tactical_snapshot(sport: str, current_seconds: float) -> dict:
    bundle = _load_sport_bundle(sport)
    sport_key = bundle["sport"]
    timeline = bundle["tactical_timeline"]

    if not timeline:
        return {"sport": sport_key, "status": "no_tactical_data"}

    # Tactical moments are ordered by their start time. Once a moment begins,
    # keep its board visible through its end and any quiet gap. A newer moment
    # replaces it as soon as that moment starts, even if older ranges overlap.
    started_items = [
        item for item in timeline if item["timestamp_seconds"] <= current_seconds
    ]
    if not started_items:
        return {"sport": sport_key, "status": "no_active_tactic"}
    active_item = started_items[-1]
    active_match_event = next(
        (
            event
            for event in load_match_events(sport_key)
            if event["start_seconds"] <= current_seconds
            and (event["end_seconds"] is None or current_seconds < event["end_seconds"])
        ),
        None,
    )

    # 1. Build Sport-Specific Live Tactical Map
    if sport_key == "cricket":
        tactical_map = _build_cricket_map(active_item)
    elif sport_key == "football":
        tactical_map = _build_football_map(active_item)
    else:
        tactical_map = _build_kabaddi_map(active_item)

    # 2. Build Live Tactical Feed Cards (Latest first)
    insight = active_item.get("tactical_insight") or {}
    ctx = active_item.get("match_context") or {}
    bat = active_item.get("batting_analysis") or {}
    bowl = active_item.get("bowling_analysis") or {}
    feed_cards = [
        {
            "timestamp_seconds": active_item.get("timestamp_seconds"),
            "phase": ctx.get("phase") or "Live Phase",
            "pressure_level": ctx.get("pressure_level") or "Balanced",
            "summary": active_item.get("event_summary"),
            "what_happened": insight.get("what_happened")
            or active_item.get("event_summary"),
            "why_it_matters": insight.get("why_it_matters")
            or ctx.get("strategic_importance"),
            "counter_move": insight.get("what_could_be_done_differently"),
            "consequence": insight.get("possible_consequence"),
            "key_player": bat.get("player") or bowl.get("player"),
            "technique": bat.get("technique")
            or bowl.get("delivery_strategy"),
        }
    ]

    # 3. Build Live Charts & Telemetry (Synced with match progression)
    progress_ratio = min(max(current_seconds / 120.0, 0.15), 1.0)
    num_unlocked = sum(
        item["timestamp_seconds"] <= current_seconds for item in timeline
    )

    if sport_key == "cricket":
        charts = {
            "primary_metric_label": "Attacking Control %",
            "primary_metric_value": min(62 + num_unlocked * 4, 88),
            "secondary_metric_label": "Bowling Pressure Index",
            "secondary_metric_value": min(54 + num_unlocked * 6, 92),
            "metrics": [
                {"label": "Bat Intent / Timing", "value": 84, "color": "blue"},
                {
                    "label": "Dot-Ball / Line Discipline",
                    "value": 71,
                    "color": "indigo",
                },
                {
                    "label": "Fielding Trap Efficiency",
                    "value": 89,
                    "color": "emerald",
                },
                {"label": "Boundary Threat Index", "value": 78, "color": "amber"},
            ],
            "zones": [
                {"zone": "Straight / V-Zone", "pct": 44},
                {"zone": "Mid-Wicket / Pull Arc", "pct": 34},
                {"zone": "Off-Side / Point Cut", "pct": 22},
            ],
        }
    elif sport_key == "football":
        charts = {
            "primary_metric_label": "Possession Dominance",
            "primary_metric_value": 58,
            "secondary_metric_label": "Expected Goals (xG)",
            "secondary_metric_value": round(0.85 + progress_ratio * 1.4, 2),
            "metrics": [
                {"label": "Pass Accuracy", "value": 89, "color": "blue"},
                {
                    "label": "High Pressing Intensity (PPDA)",
                    "value": 82,
                    "color": "indigo",
                },
                {"label": "Final Third Entries", "value": 74, "color": "emerald"},
                {"label": "Box Threat Creation", "value": 79, "color": "amber"},
            ],
            "zones": [
                {"zone": "Left Wing Overload", "pct": 42},
                {"zone": "Central Half-Spaces", "pct": 35},
                {"zone": "Right Channel", "pct": 23},
            ],
        }
    else:
        charts = {
            "primary_metric_label": "Raid Strike Rate",
            "primary_metric_value": 68,
            "secondary_metric_label": "Tackle Success %",
            "secondary_metric_value": 56,
            "metrics": [
                {"label": "Raider Speed & Escape", "value": 81, "color": "blue"},
                {
                    "label": "Corner Chain Synergy",
                    "value": 77,
                    "color": "indigo",
                },
                {
                    "label": "Bonus Line Exploitation",
                    "value": 64,
                    "color": "emerald",
                },
                {"label": "Do-or-Die Conversion", "value": 85, "color": "amber"},
            ],
            "zones": [
                {"zone": "Left Corner / Baulk", "pct": 46},
                {"zone": "Center Bonus Line", "pct": 31},
                {"zone": "Right Cover Lobby", "pct": 23},
            ],
        }

    # Find matching phase analysis block
    active_phase_name = (
        (active_item.get("match_context") or {}).get("phase") or ""
    ).lower()
    active_phase_detail = next(
        (
            p
            for p in bundle["phase_analysis"]
            if p.get("phase", "").lower() == active_phase_name
        ),
        None,
    )

    return {
        "sport": sport_key,
        "current_time_seconds": round(current_seconds, 1),
        "match_phase": (
            {key: value for key, value in active_match_event.items() if key != "event_id"}
            if active_match_event
            else None
        ),
        "tactical_map": tactical_map,
        "tactical_feed": feed_cards,
        "live_charts": charts,
        "active_phase": active_phase_detail,
        "overall_match_analysis": bundle["overall_match_analysis"],
    }
