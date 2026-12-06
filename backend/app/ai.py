"""Grounded sports coach: retrieval (pgvector) -> prompt -> Groq streaming -> SSE events."""
import json

from groq import Groq

from app import rag
from app.config import GROQ_API_KEY, GROQ_MODEL
from app.commentry.tactics_engine import get_recent_match_context

SYSTEM = """You are GamePulse Coach, a warm, sharp sports teacher for complete beginners.
You only cover cricket, football (soccer) and kabaddi. Politely steer off-topic questions back to these sports.

How to answer:
- Ground every rule, term and position in the CONTEXT blocks below and cite them inline like [1] or [2].
- Use match commentary, event and tactic chunks to explain what happened in the supplied match data; don't present those records as official laws or current live facts.
- Refer to the retrieved source filename when answering from match data, and distinguish those records from verified rule sources.
- When the user is watching a video, use the supplied playback timestamp and timestamped context from the 60 seconds before it. Treat this as the visible video's recent past, not a claim about a real-world live match.
- Answer warmly and directly in simple language. If a timestamped tactic is relevant, explain what happened and why it matters without inventing details.
- Keep answers sweet and concise, usually under 120 words. Use short paragraphs or bullets and **bold** key terms.
- If the CONTEXT does not cover the question, say so in one line, then give a brief answer labelled "General knowledge (not from the GamePulse library)".
- Never invent law numbers, statistics or records. If unsure, say so.
- If the user is watching a stream or on a page, use that to make the answer relevant, but do not claim to see the video."""

_client: Groq | None = None


def _groq() -> Groq:
    global _client
    if not GROQ_API_KEY:
        raise RuntimeError("missing_key")
    if _client is None:
        _client = Groq(api_key=GROQ_API_KEY)
    return _client


def sse(event: str, data) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


def _label(content: str) -> str:
    return content.split("\n", 1)[0][:90]


def _video_timestamp(seconds: float) -> str:
    total = max(0, int(seconds))
    return f"{total // 60:02d}:{total % 60:02d}"


def _format_recent_match_context(recent: dict) -> str:
    start = _video_timestamp(recent["window_start_seconds"])
    end = _video_timestamp(recent["video_time_seconds"])
    lines = [
        f"Visible {recent['sport']} video context from {start} through {end} (previous 60 seconds):"
    ]
    for item in recent["match_events"]:
        lines.append(
            f"Completed match phase at {_video_timestamp(item['start_seconds'])}-"
            f"{_video_timestamp(item['end_seconds'])}: {item['title']}. {item['description']}"
        )
    for item in recent["commentary"]:
        lines.append(
            f"Completed commentary at {_video_timestamp(item['start_seconds'])}-"
            f"{_video_timestamp(item['end_seconds'])}: {item['text']}"
        )
    for item in recent["tactical_moments"]:
        detail = "; ".join(item["details"])
        line = f"Tactical moment at {_video_timestamp(item['timestamp_seconds'])}"
        if item.get("phase"):
            line += f" ({item['phase']})"
        line += f": {item['summary']}"
        if detail:
            line += f" Details: {detail}"
        lines.append(line)
    carried = recent.get("carried_forward_tactic")
    if carried:
        line = (
            f"Latest tactical board item still in effect, from "
            f"{_video_timestamp(carried['timestamp_seconds'])}: {carried['summary']}"
        )
        if carried["details"]:
            line += f" Details: {'; '.join(carried['details'])}"
        lines.append(line)
    if len(lines) == 1:
        lines.append("No timestamped match records are available in this interval.")
    return "\n".join(lines)


def chat_stream(history: list[dict], context: dict):
    try:
        question = history[-1]["content"]
        # A live player's selected sport anchors match context. For the general
        # coach, use a sport explicitly named in the question when available.
        sport = context.get("sport") or rag.detect_sport(question)

        # short follow-ups ("and in T20?") borrow the previous user turn for retrieval
        query = question
        if len(question.split()) <= 4:
            prev = [m["content"] for m in history[:-1] if m["role"] == "user"]
            if prev:
                query = f"{prev[-1]} {question}"

        timestamped_chunk = None
        video_time = context.get("video_time_seconds")
        video_sport = context.get("sport")
        if video_time is not None and video_sport:
            try:
                recent = get_recent_match_context(video_sport, float(video_time), 60)
                timestamped_chunk = {
                    "entity_type": "timestamp_context",
                    "content": _format_recent_match_context(recent),
                    "sport": sport,
                    "source_title": "Timestamped match files (previous minute)",
                    "source_url": None,
                    "last_verified_date": None,
                    "score": 1.0,
                }
            except (TypeError, ValueError):
                timestamped_chunk = None

        retrieved = [
            chunk for chunk in rag.retrieve(query, sport, k=4 if timestamped_chunk else 5)
            if chunk["score"] >= 0.2
        ]
        chunks = ([timestamped_chunk] if timestamped_chunk else []) + retrieved
        yield sse("sources", [
            {"n": i + 1, "title": _label(c["content"]), "type": c["entity_type"], "source": c["source_title"],
             "url": c["source_url"], "verified": c["last_verified_date"] is not None, "sport": c["sport"]}
            for i, c in enumerate(chunks)
        ])

        ctx_text = "\n\n".join(f"[{i+1}] ({c['entity_type']}, {c['source_title']})\n{c['content']}" for i, c in enumerate(chunks)) \
            or "(no relevant entries found)"
        page = []
        if context.get("page"):
            page.append(f"Current screen: {context['page']}")
        if context.get("stream_title"):
            page.append(f"User is watching: {context['stream_title']}")
        if context.get("sport"):
            page.append(f"Current sport focus: {context['sport']}")
        system = SYSTEM + ("\n\n" + "\n".join(page) if page else "") + f"\n\nCONTEXT:\n{ctx_text}"

        messages = [{"role": "system", "content": system}] + history[-8:]
        stream = _groq().chat.completions.create(
            model=GROQ_MODEL, messages=messages, temperature=0.3, max_tokens=700, stream=True,
        )
        for part in stream:
            delta = part.choices[0].delta.content
            if delta:
                yield sse("token", delta)
        yield sse("done", {})
    except RuntimeError as e:
        msg = "The coach isn't configured yet. Add GROQ_API_KEY to backend/.env and restart the server." \
            if str(e) == "missing_key" else "Something went wrong."
        yield sse("error", msg)
    except Exception as e:  # network / rate limit / model errors
        print("AI error:", repr(e))
        yield sse("error", "The coach is unavailable right now. Please try again in a moment.")
