import asyncio
import json
import edge_tts
from livekit import api, rtc
import miniaudio

from app.commentry.loader import get_active_beat, load_sport_timeline
from app.commentry.persona import generate_live_line
from app.config import LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_URL

SAMPLE_RATE = 48000
NUM_CHANNELS = 1
SAMPLES_PER_FRAME = 960  # 20ms frame at 48kHz

# Different voices for Beginner vs Tactical
VOICES = {
    "beginner": "en-US-AndrewNeural",  # Warm, friendly coach voice
    "tactical": "en-GB-RyanNeural",  # Sharp British broadcast analyst voice
}


class LiveKitCommentatorSession:

    def __init__(self, room_name: str, sport: str, initial_mode: str = "beginner"):
        self.room_name = room_name
        self.sport = sport.lower()
        self.mode = initial_mode
        self.current_video_time: float = 0.0
        self.last_video_time: float = 0.0
        self.spoken_beats: set[str] = set()
        self.running = False
        self.room = rtc.Room()
        self.audio_source = rtc.AudioSource(SAMPLE_RATE, NUM_CHANNELS)
        self._task: asyncio.Task | None = None
        self._speak_lock = asyncio.Lock()

    async def start(self):
        # Warm timeline cache
        load_sport_timeline(self.sport)

        # Create bot token
        token = (
            api.AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET)
            .with_identity(f"ai-commentator-{self.sport}")
            .with_name("GamePulse AI Commentator")
            .with_grants(
                api.VideoGrants(
                    room_join=True,
                    room=self.room_name,
                    can_publish=True,
                    can_subscribe=True,
                    can_publish_data=True,
                )
            )
            .to_jwt()
        )

        # Listen for SYNC_TIME and SET_MODE messages from Frontend Player
        @self.room.on("data_received")
        def on_data(data_packet: rtc.DataPacket):
            try:
                payload = json.loads(data_packet.data.decode("utf-8"))
                msg_type = payload.get("type")

                if msg_type == "SYNC_TIME":
                    new_t = float(payload.get("current_time", 0.0))
                    # Detect video loop reset
                    if new_t + 5.0 < self.last_video_time:
                        self.spoken_beats.clear()
                    self.last_video_time = new_t
                    self.current_video_time = new_t

                elif msg_type == "SET_MODE":
                    new_mode = payload.get("mode", "beginner")
                    if new_mode in ("beginner", "tactical") and new_mode != self.mode:
                        self.mode = new_mode
                        # Allow re-commentating current beat in the new persona!
                        self.spoken_beats.clear()
            except Exception as e:
                print("[LiveKit Worker] Data error:", e)

        await self.room.connect(LIVEKIT_URL, token)

        # Publish WebRTC Audio Track
        track = rtc.LocalAudioTrack.create_audio_track(
            "ai-commentary-voice", self.audio_source
        )
        options = rtc.TrackPublishOptions(source=rtc.TrackSource.SOURCE_MICROPHONE)
        await self.room.local_participant.publish_track(track, options)
        print(f"[LiveKit Worker] Published audio track for '{self.room_name}'")

        self.running = True
        self._task = asyncio.create_task(self._broadcast_loop())
        print(
            f"[LiveKit Worker] Connected to room '{self.room_name}' for sport '{self.sport}'"
        )

    async def stop(self):
        self.running = False
        if self._task:
            self._task.cancel()
        await self.room.disconnect()
        print(f"[LiveKit Worker] Disconnected from room '{self.room_name}'")

    async def _send_caption(self, payload: dict):
        data = json.dumps(payload).encode("utf-8")
        await self.room.local_participant.publish_data(data, reliable=True)

    async def _send_error(self, error_type: str, message: str):
        await self._send_caption(
            {"type": error_type, "message": message, "sport": self.sport}
        )

    async def _synthesize_and_stream_audio(self, text: str, mode: str):
        """Synthesizes speech with Edge-TTS, decodes to 48kHz PCM, and streams 20ms frames to LiveKit."""
        voice = VOICES.get(mode, VOICES["beginner"])
        communicate = edge_tts.Communicate(text, voice, rate="+6%")

        mp3_bytes = bytearray()
        word_timings = []
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                mp3_bytes.extend(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                boundary = chunk.get("data", {})
                word = str(boundary.get("text", "")).strip()
                if word:
                    word_timings.append(
                        {
                            "text": word,
                            "start_seconds": float(boundary.get("offset", 0)) / 10_000_000,
                            "duration_seconds": float(boundary.get("duration", 0)) / 10_000_000,
                        }
                    )

        if not mp3_bytes:
            return False

        # Decode MP3 to 48kHz 16-bit mono PCM in memory
        decoded = await asyncio.to_thread(
            miniaudio.decode,
            bytes(mp3_bytes),
            output_format=miniaudio.SampleFormat.SIGNED16,
            nchannels=NUM_CHANNELS,
            sample_rate=SAMPLE_RATE,
        )
        pcm_samples = memoryview(decoded.samples).cast("b")
        bytes_per_frame = SAMPLES_PER_FRAME * 2  # 2 bytes per int16 sample
        audio_duration = len(pcm_samples) / (2 * SAMPLE_RATE)

        # Edge TTS normally returns exact word boundaries. Keep a duration-weighted
        # fallback for voices or responses that omit boundary metadata.
        if not word_timings:
            words = text.split()
            weights = [max(1, len(word.strip(".,!?;:—-"))) for word in words]
            total_weight = sum(weights) or 1
            cursor = 0.0
            for word, weight in zip(words, weights):
                word_duration = audio_duration * weight / total_weight
                word_timings.append(
                    {"text": word, "start_seconds": cursor, "duration_seconds": word_duration}
                )
                cursor += word_duration

        await self._send_caption(
            {
                "type": "COMMENTARY_WORD_TIMINGS",
                "words": word_timings,
                "audio_duration_seconds": audio_duration,
            }
        )

        frames_sent = 0
        for i in range(0, len(pcm_samples) - bytes_per_frame + 1, bytes_per_frame):
            if not self.running or self.mode != mode:
                break  # Interrupt immediately if user switched mode!
            frame_bytes = pcm_samples[i : i + bytes_per_frame]
            frame = rtc.AudioFrame(
                data=frame_bytes,
                sample_rate=SAMPLE_RATE,
                num_channels=NUM_CHANNELS,
                samples_per_channel=SAMPLES_PER_FRAME,
            )
            await self.audio_source.capture_frame(frame)
            frames_sent += 1
            await asyncio.sleep(SAMPLES_PER_FRAME / SAMPLE_RATE)
        return frames_sent > 0

    async def _broadcast_loop(self):
        while self.running:
            try:
                beat = get_active_beat(self.sport, self.current_video_time)
                if beat and beat.beat_id not in self.spoken_beats:
                    async with self._speak_lock:
                        self.spoken_beats.add(beat.beat_id)
                        active_mode = self.mode

                        # 1. Generate Beginner or Tactical line via Groq
                        try:
                            line, is_fallback = await asyncio.to_thread(
                                generate_live_line,
                                beat,
                                active_mode,
                                self.current_video_time,
                            )
                        except Exception as e:
                            print("[LiveKit Commentary Text Error]:", repr(e))
                            await self._send_error(
                                "COMMENTARY_ERROR",
                                "Groq did not return commentary text. Check the [LiveKit Commentary Text Error] backend log for the model response details.",
                            )
                            continue

                        if not (
                            beat.start_seconds
                            <= self.current_video_time
                            < beat.end_seconds
                        ):
                            print(
                                "[LiveKit Worker] Discarded commentary generated after its video moment passed:",
                                beat.beat_id,
                            )
                            continue

                        if not line:
                            await self._send_error(
                                "COMMENTARY_ERROR",
                                "The AI returned an empty commentary line. Check the backend logs and model settings.",
                            )
                            continue

                        if self.running:
                            # 2. Send Live Caption + Tactical Meta over LiveKit DataChannel
                            tactic_badge = None
                            if beat.tactic:
                                tactic_badge = (
                                    beat.tactic.get("match_context", {}).get("phase")
                                    or beat.tactic.get("batting_analysis", {}).get(
                                        "technique"
                                    )
                                )

                            await self._send_caption(
                                {
                                    "type": "COMMENTARY_BEAT",
                                    "beat_id": beat.beat_id,
                                    "mode": active_mode,
                                    "text": line,
                                    "is_fallback": is_fallback,
                                    "timestamp": beat.start_seconds,
                                    "players": beat.players,
                                    "event_type": (
                                        beat.event.get("event_type")
                                        if beat.event
                                        else "live_play"
                                    ),
                                    "tactic_badge": tactic_badge,
                                }
                            )

                            # 3. Stream WebRTC Voice Audio into LiveKit Room
                            try:
                                audio_sent = await self._synthesize_and_stream_audio(
                                    line, active_mode
                                )
                                if not audio_sent:
                                    print("[LiveKit Worker] Voice service returned no audio")
                                    await self._send_error(
                                        "VOICE_ERROR",
                                        "AI voice generation returned no audio. Check Edge TTS connectivity and backend logs.",
                                    )
                            except Exception as e:
                                print("[LiveKit Worker Voice Error]:", repr(e))
                                await self._send_error(
                                    "VOICE_ERROR",
                                    "AI voice streaming failed. Check backend logs for the audio error.",
                                )
            except asyncio.CancelledError:
                break
            except Exception as e:
                print("[LiveKit Broadcast Loop Error]:", repr(e))

            await asyncio.sleep(0.4)


# Active Sessions Registry
ACTIVE_SESSIONS: dict[str, LiveKitCommentatorSession] = {}
