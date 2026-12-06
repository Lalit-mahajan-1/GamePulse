import asyncio
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from app.commentry.notifier import set_streams_start_time
from app.routers import ai, commentary, notifications, sports
from app import rag
from app.stream_clock import get_shared_stream_time


STREAMS_STARTED_AT = time.time()
set_streams_start_time(STREAMS_STARTED_AT)

@asynccontextmanager
async def lifespan(_: FastAPI):
    await asyncio.to_thread(rag._model)  # warm the embedding model so the first question is fast
    yield


app = FastAPI(title="GamePulse API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

BASE_DIR = Path(__file__).resolve().parent.parent
VIDEOS_DIR = BASE_DIR / "videos"
app.mount("/stream", StaticFiles(directory=str(VIDEOS_DIR)), name="stream")

app.include_router(sports.router)
app.include_router(ai.router)
app.include_router(commentary.router)
app.include_router(notifications.router)


@app.get("/api/streams")
def get_streams():
    base = "http://localhost:8000/stream"
    return [
        {"id": 0, "title": "India vs Australia - World Series", "category": "CRICKET", "stream_url": f"{base}/Cricket.mp4"},
        {"id": 1, "title": "Champions League Final - Live Coverage", "category": "FOOTBALL", "stream_url": f"{base}/Football.mp4"},
        {"id": 2, "title": "Pro Kabaddi League - Grand Finale", "category": "KABBADI", "stream_url": f"{base}/Kabbadi.mp4"},
    ]


@app.get("/api/streams/{stream_id}/time")
def get_stream_time(stream_id: int, duration_seconds: float = Query(gt=0, le=86400)):
    """Return the shared playback position for a looping stream."""
    if stream_id not in (0, 1, 2):
        raise HTTPException(status_code=404, detail="Stream not found")

    return get_shared_stream_time(stream_id, duration_seconds)
