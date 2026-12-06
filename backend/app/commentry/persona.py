import re

from groq import Groq
from app import rag
from app.commentry.loader import BroadcastBeat
from app.config import GROQ_API_KEY, GROQ_MODEL

_groq_client: Groq | None = None


def _client() -> Groq:
    global _groq_client
    if not GROQ_API_KEY:
        raise RuntimeError("Missing GROQ_API_KEY in .env")
    if _groq_client is None:
        _groq_client = Groq(api_key=GROQ_API_KEY)
    return _groq_client


BEGINNER_SYSTEM_PROMPT = """You are GamePulse Live AI Commentator in BEGINNER-FRIENDLY mode.
You are speaking LIVE over a sports broadcast to someone new to the sport.
Rules for your spoken output:
- Speak naturally like a warm, energetic live TV host explaining the play in real time.
- Maximum 28 words (2 short punchy sentences so you finish speaking before the next ball/play).
- State WHAT just happened (player + action) and explain the sport term/rule in super simple words.
- If a structured event or tactical summary is provided, comment only on that timestamped event; ignore other moments in the segment transcript.
- Do NOT use markdown, bullet points, or citations like [1]. Output pure spoken dialogue only."""

TACTICAL_SYSTEM_PROMPT = """You are GamePulse Live AI Commentator in PRO TACTICAL ANALYST mode (like Harsha Bhogle / Gary Neville).
You are speaking LIVE over a sports broadcast to an experienced fan who wants deep strategy.
Rules for your spoken output:
- Maximum 32 words (2 sharp, analytical sentences that fit the live broadcast window).
- Focus on technique, bowling/attacking line & length, field placement, captaincy setup, and momentum shift.
- If a structured event or tactical summary is provided, comment only on that timestamped event; ignore other moments in the segment transcript.
- Sound like an elite broadcast pundit analyzing WHY the play happened.
- Do NOT use markdown or bullet points. Output pure spoken dialogue only."""


def _build_fact_sheet(beat: BroadcastBeat, mode: str) -> str:
    parts = [f"Sport: {beat.sport.upper()}"]
    if beat.match_event:
        parts.append(
            "Current event.json match phase (broad context only; do not treat it as a specific play): "
            f"{beat.match_event.get('title')}. {beat.match_event.get('description', '')}"
        )
    if beat.event or beat.tactic:
        parts.append("Timestamp-matched event analysis takes precedence over the broad transcript below.")
    parts.append(f"Commentary for the active timestamp range: {beat.original_commentary}")

    # Extract structured Event JSON details
    if beat.event:
        e = beat.event
        evt_type = e.get("event_type", "")
        batter = e.get("batter") or e.get("player")
        shot = e.get("shot", {}) if isinstance(e.get("shot"), dict) else {}
        wicket = (
            e.get("wicket", {}) if isinstance(e.get("wicket"), dict) else {}
        )
        parts.append(
            f"Structured Event: type={evt_type}, player={batter}, "
            f"shot={shot.get('shot_type')} ({shot.get('shot_direction')}), "
            f"wicket={wicket.get('is_wicket')} ({wicket.get('dismissal_type')} by {wicket.get('fielder')})"
        )

    # Extract structured Tactics JSON details
    if beat.tactic:
        t = beat.tactic
        summary = t.get("event_summary", "")
        bat_a = t.get("batting_analysis", {}) or {}
        bowl_a = t.get("bowling_analysis", {}) or {}
        field_a = t.get("fielding_analysis", {}) or {}
        insight = t.get("tactical_insight", {}) or {}
        context = t.get("match_context", {}) or {}
        raid = t.get("raiding_strategy", {}) or {}
        defense = t.get("defensive_strategy", {}) or {}

        parts.append(
            f"Tactical Summary: {summary}\n"
            f"Batting Technique/Decision: {bat_a.get('technique')} | {bat_a.get('decision')}\n"
            f"Bowling Strategy: {bowl_a.get('delivery_strategy')} | {bowl_a.get('line_and_length')}\n"
            f"Field Placement: {field_a.get('field_placement')} ({field_a.get('fielding_strategy')})\n"
            f"Match Context: Phase={context.get('phase')}, Pressure={context.get('pressure_level')}\n"
            f"Key Insight: {insight.get('what_happened')} -> {insight.get('why_it_matters')}"
        )
        if raid or defense:
            parts.append(
                f"Kabaddi Raid Strategy: {raid.get('technique')} | {raid.get('description')}\n"
                f"Kabaddi Defensive Strategy: {defense.get('formation')} | {defense.get('strategy')}"
            )

    # If Beginner mode, pull 1 quick rule definition from pgvector RAG
    if mode == "beginner":
        try:
            search_q = ""
            if beat.event:
                search_q = f"{beat.event.get('event_type', '')} {beat.event.get('wicket', {}).get('dismissal_type', '')}"
            if not search_q.strip():
                search_q = beat.original_commentary[:120]
            rag_chunks = rag.retrieve(search_q, beat.sport, k=1)
            if rag_chunks:
                parts.append(
                    f"Beginner Rule Reference: {rag_chunks[0]['content'][:250]}"
                )
        except Exception:
            pass  # Graceful fallback if DB isn't seeded yet

    return "\n".join(parts)


def _spoken_fallback(beat: BroadcastBeat, mode: str) -> str:
    tactic = beat.tactic or {}
    insight = tactic.get("tactical_insight") or {}
    if mode == "tactical":
        text = " ".join(
            part
            for part in (
                tactic.get("event_summary"),
                insight.get("why_it_matters"),
            )
            if part
        )
    else:
        text = insight.get("what_happened") or tactic.get("event_summary") or ""

    if not text:
        text = beat.original_commentary.strip()
        text = re.split(r"(?<=[.!?])\s+", text, maxsplit=1)[0]
    if not text and beat.match_event:
        text = beat.match_event.get("title", "")

    words = text.split()
    if not words:
        return ""
    limit = 32 if mode == "tactical" else 28
    line = " ".join(words[:limit]).strip(" ,;:")
    if line and line[-1] not in ".!?":
        line += "."
    return line


def generate_live_line(
    beat: BroadcastBeat,
    mode: str,
    current_seconds: float | None = None,
) -> tuple[str, bool]:
    """Calls Groq to generate a tight, timestamp-fitted spoken line."""
    system_prompt = (
        BEGINNER_SYSTEM_PROMPT if mode == "beginner" else TACTICAL_SYSTEM_PROMPT
    )
    facts = _build_fact_sheet(beat, mode)

    user_prompt = (
        f"Shared video clock is at {current_seconds if current_seconds is not None else beat.start_seconds:.1f}s; "
        f"the active source range is {beat.start_seconds:.1f}-{beat.end_seconds:.1f}s.\n"
        f"Use only information that matches this source range.\n{facts}\n\n"
        f"Deliver the live {mode.upper()} commentary line now:"
    )

    request_options = {}
    if GROQ_MODEL.startswith("openai/gpt-oss-"):
        request_options.update(
            reasoning_effort="low",
            include_reasoning=False,
        )

    try:
        resp = _client().chat.completions.create(
            model=GROQ_MODEL,
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            temperature=0.35,
            max_completion_tokens=1024,
            **request_options,
        )
    except Exception as error:
        fallback = _spoken_fallback(beat, mode)
        if not fallback:
            raise
        print(
            "[LiveKit Commentary Text Warning] Groq request failed "
            f"({type(error).__name__}: {error}); using timestamped match-data fallback."
        )
        return fallback, True
    choice = resp.choices[0]
    message = choice.message
    text = (message.content or "").strip().strip('"')
    if not text:
        fallback = _spoken_fallback(beat, mode)
        usage = resp.usage
        completion_tokens = usage.completion_tokens if usage else "unknown"
        reasoning = getattr(message, "reasoning", None)
        diagnostic = (
            f"model={GROQ_MODEL}, finish_reason={choice.finish_reason}, "
            f"completion_tokens={completion_tokens}, reasoning_only={bool(reasoning)}"
        )
        if fallback:
            print(f"[LiveKit Commentary Text Warning] Empty model output ({diagnostic}); using timestamped match-data fallback.")
            return fallback, True
        raise RuntimeError(f"Groq returned no commentary text ({diagnostic}) and no match-data fallback was available.")
    return text, False
