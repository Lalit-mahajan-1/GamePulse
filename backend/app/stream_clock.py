import time


STREAMS_STARTED_AT = time.time()
VALID_STREAM_IDS = {0, 1, 2}


def get_shared_stream_time(stream_id: int, duration_seconds: float) -> dict:
    if stream_id not in VALID_STREAM_IDS:
        raise ValueError("Stream not found")
    if duration_seconds <= 0 or duration_seconds > 86400:
        raise ValueError("duration_seconds must be greater than 0 and at most 86400")

    server_time = time.time()
    elapsed = server_time - STREAMS_STARTED_AT
    return {
        "stream_id": stream_id,
        "current_time_seconds": round(elapsed % duration_seconds, 3),
        "duration_seconds": duration_seconds,
        "server_time_seconds": server_time,
    }
