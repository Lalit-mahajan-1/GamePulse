import asyncio
import json
from collections import deque
from fastapi import APIRouter, Query
from fastapi.responses import StreamingResponse

from app.commentry.notifier import (
    get_all_normalized_timelines,
    get_synchronized_clash_state,
)

router = APIRouter(prefix="/api/notifications", tags=["notifications"])


@router.get("/live")
def live_clash_and_recommendations(
    current_sport: str | None = Query(
        default=None,
        description="The sport the user is currently watching (cricket, football, kabaddi)",
    ),
    cricket_t: float | None = Query(default=None),
    football_t: float | None = Query(default=None),
    kabaddi_t: float | None = Query(default=None),
):
    """
    Synchronously evaluates all 3 sports at once using Binary Search + Max-Heap
    and returns high-priority alerts + the #1 recommended stream to watch.
    """
    overrides = {}
    if cricket_t is not None:
        overrides["cricket"] = cricket_t
    if football_t is not None:
        overrides["football"] = football_t
    if kabaddi_t is not None:
        overrides["kabaddi"] = kabaddi_t

    return get_synchronized_clash_state(
        current_sport=current_sport,
        override_times=overrides if overrides else None,
    )


@router.get("/stream")
async def stream_live_notifications(
    current_sport: str | None = Query(default=None),
):
    """
    Real-Time SSE (Server-Sent Events) pipeline that pushes high-priority clash alerts
    and best-stream recommendations every second.
    """

    async def event_generator():
        sent_alert_keys = deque(maxlen=128)
        sent_alert_key_set = set()
        while True:
            state = get_synchronized_clash_state(current_sport=current_sport)
            top_alerts = state["high_priority_notifications"]

            # Always send the live excitement radar update
            yield f"event: radar\ndata: {json.dumps(state)}\n\n"

            # Emit each new high-priority event once. Sending only the top item
            # drops simultaneous spikes from the other sports.
            for alert in top_alerts:
                alert_key = f"{alert['sport']}:{alert['event_id']}:{alert['alert_type']}"
                if alert_key in sent_alert_key_set:
                    continue
                if len(sent_alert_keys) == sent_alert_keys.maxlen:
                    sent_alert_key_set.discard(sent_alert_keys.popleft())
                sent_alert_keys.append(alert_key)
                sent_alert_key_set.add(alert_key)
                yield f"event: high_priority_alert\ndata: {json.dumps(alert)}\n\n"

            await asyncio.sleep(1.0)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/timeline")
def inspect_all_timelines():
    """Returns all normalized events across Cricket, Football, and Kabaddi."""
    return get_all_normalized_timelines()
