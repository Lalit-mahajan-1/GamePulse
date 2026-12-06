import uuid
from typing import Literal

from fastapi import APIRouter, Query
from livekit import api
from pydantic import BaseModel

from app.config import LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_URL
from app.commentry.loader import load_sport_timeline
from app.commentry.tactics_engine import get_live_tactical_snapshot
from app.commentry.worker import ACTIVE_SESSIONS, LiveKitCommentatorSession
from app.stream_clock import get_shared_stream_time

router = APIRouter(prefix="/api/commentary", tags=["commentary"])


class StartSessionIn(BaseModel):
    sport: Literal["cricket", "football", "kabaddi"]
    mode: Literal["beginner", "tactical"] = "beginner"


@router.post("/session")
async def create_commentary_session(body: StartSessionIn):
    room_name = f"gamepulse-{body.sport.lower()}-{uuid.uuid4().hex[:6]}"

    # Generate Viewer Token for the React Frontend
    viewer_token = (
        api.AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET)
        .with_identity(f"viewer-{uuid.uuid4().hex[:4]}")
        .with_name("GamePulse Viewer")
        .with_grants(
            api.VideoGrants(
                room_join=True,
                room=room_name,
                can_publish=True,
                can_subscribe=True,
                can_publish_data=True,
            )
        )
        .to_jwt()
    )

    # Spawn the AI Commentator Bot in the same LiveKit Room
    session = LiveKitCommentatorSession(
        room_name=room_name, sport=body.sport, initial_mode=body.mode
    )
    await session.start()
    ACTIVE_SESSIONS[room_name] = session

    return {
        "room_name": room_name,
        "livekit_url": LIVEKIT_URL,
        "token": viewer_token,
        "sport": body.sport.lower(),
        "mode": body.mode,
    }


@router.post("/session/{room_name}/stop")
async def stop_commentary_session(room_name: str):
    session = ACTIVE_SESSIONS.pop(room_name, None)
    if session:
        await session.stop()
    return {"status": "stopped", "room_name": room_name}


@router.get("/timeline/{sport}")
def preview_timeline(sport: str):
    """Debug endpoint with timestamped commentary and summaries, without internal IDs."""
    beats = load_sport_timeline(sport)
    return {
        "sport": sport,
        "total_beats": len(beats),
        "beats": [
            {
                "start_seconds": beat.start_seconds,
                "end_seconds": beat.end_seconds,
                "commentary": beat.original_commentary,
                "players": beat.players,
                "summary": (beat.tactic or {}).get("event_summary"),
                "match_phase": (beat.match_event or {}).get("title"),
            }
            for beat in beats
        ],
    }


@router.get("/tactics/{sport}/live")
def get_live_tactics(
    sport: str,
    stream_id: int = Query(ge=0, le=2),
    duration_seconds: float = Query(gt=0, le=86400),
    current_time_seconds: float | None = Query(default=None, ge=0),
):
    """Returns analysis for the video position, falling back to the shared clock."""
    timing = get_shared_stream_time(stream_id, duration_seconds)
    playback_time = (
        current_time_seconds % duration_seconds
        if current_time_seconds is not None
        else timing["current_time_seconds"]
    )
    return get_live_tactical_snapshot(sport, playback_time)
