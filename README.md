# GamePulse

GamePulse is a sports learning and live-match companion for cricket, football, and kabaddi. It combines a looping shared video, timestamp-aware analysis, real-time AI voice commentary, a grounded sports coach, and short learning paths.

The repository contains a React and Vite frontend, a FastAPI backend, PostgreSQL with pgvector, and local match data. LiveKit carries the optional AI commentary audio from the backend worker to each viewer's browser.

## Contents

- [What GamePulse does](#what-gamepulse-does)
- [Core features](#core-features)
- [Architecture](#architecture)
- [Repository layout](#repository-layout)
- [Requirements](#requirements)
- [Local setup](#local-setup)
- [Database and sports data](#database-and-sports-data)
- [API reference](#api-reference)
- [Configuration](#configuration)
- [Frontend behavior](#frontend-behavior)
- [Backend behavior](#backend-behavior)
- [Troubleshooting](#troubleshooting)
- [Development notes](#development-notes)

## What GamePulse does

GamePulse lets a viewer choose a sport and follow a continuous shared broadcast. The player loops each source video and synchronizes viewers against a backend clock, so opening a stream does not restart it from the beginning.

While watching, viewers can enable AI voice commentary in beginner or tactical mode, inspect a tactical board, open the beginner roadmap, or ask the GamePulse Coach about the match and the rules of the sport.

The home screen also surfaces important match moments and recommended streams. Learning content is organized by sport and is available outside the player too.

## Core features

### 1. Shared live-style streams

The stream catalog exposes cricket, football, and kabaddi video entries. Videos loop at their natural duration and use the backend shared clock to pick the current position when a viewer opens or reloads a stream.

The clock is a synchronized replay clock: it is not a third-party broadcast feed. The timestamp is relative to the video, not wall-clock match time.

The player supports regular viewing and a split layout with a wide video area and a narrower feature panel. Video controls include mute and split-view actions.

### 2. Real-time AI voice commentary

The viewer can enable commentary and choose **Beginner** or **Tactical** mode. The browser requests a commentary session from FastAPI and joins the returned LiveKit room using the session token and LiveKit server URL.

The backend worker follows the sport's timestamped match timeline. At a relevant moment it prepares a short spoken line, synthesizes audio, and publishes the audio track to the room. Captions and speaking state are sent as data messages.

When the AI voice is active, the frontend lowers or mutes the source video's audio to make the commentary audible. The on-screen voice orb responds to the worker's speaking state. The transcript is shown in the commentary feature.

### 3. Timestamped tactical visuals

The tactical panel requests a snapshot for the current video position. The API uses timestamped tactical JSON and match events to select the latest tactic that has started; the board remains visible until a later tactic replaces it.

Snapshots can include a sport-specific map, players or positions, movement arrows, the current match phase, a tactical feed, and match metrics. The UI does not expose internal event identifiers to viewers.

The tactical endpoint accepts the player's current timestamp when available. If it is omitted, the endpoint uses the shared stream clock as a fallback.

### 4. Timestamp-aware GamePulse Coach

The navbar Coach button opens the assistant. During a match, it appears in the player's side panel so the user can keep watching while asking a question.

Each live question includes the current video timestamp and selected sport. The backend gathers match events, completed commentary, and tactics from the preceding minute, then combines them with semantically retrieved reference data.

The answer is streamed as text and includes source cards. Match records are treated as match context; they are not presented as official rules or current real-world live facts. The coach is designed to answer in concise, friendly language and to say when the available data does not cover a question.

### 5. Sport learning and match notifications

The beginner roadmap provides sport-specific modules and topics. Rule summaries, positions, concepts, and animated lessons are loaded from the sports API.

The notification service evaluates timestamped moments across the supported sports. Its Server-Sent Events (SSE) endpoint sends radar updates and new high-priority alerts to the frontend notification drawer.

The home screen can recommend a stream based on the upcoming or important match moments available in the local event data.

## Architecture

```text
Browser (React + Vite)
  | REST / SSE                         | WebRTC audio + data
  v                                     v
FastAPI application ----------------> LiveKit Cloud or server
  |  |  |  |                             ^
  |  |  |  +-- timestamped JSON          |
  |  |  +----- Groq text generation     |
  |  +-------- PostgreSQL + pgvector    |
  +----------- local looping video      |
```

### Frontend

`frontend/src/App.jsx` owns the high-level screen, selected stream, split-view state, active player feature, and notification drawer state.

`Navbar.jsx` provides navigation, Coach access, and notifications. `StreamCarousel` shows the home stream cards. `LivePlayer.jsx` composes the video and its three feature panels: commentary, tactical visuals, and the beginner roadmap.

`LiveVideo.jsx` handles the HTML video element and synchronizes it against the backend clock. `useLiveCommentary.js` manages the browser's LiveKit session. `AIAssistant.jsx` handles the Coach conversation and streamed answer UI.

The frontend uses React, Vite, Tailwind CSS, Framer Motion, Lucide icons, and the LiveKit browser client. The API base URL is set with `VITE_API_URL`.

### Backend

`backend/main.py` creates the FastAPI app, configures CORS, mounts the local video directory, warms the embedding model, and registers API routers.

`app/routers/` contains HTTP endpoints for sports learning, AI chat, commentary, and notifications. `app/commentry/` contains timeline loading, voice generation, LiveKit session management, tactical snapshots, and match-alert logic.

`app/ai.py` retrieves relevant data, formats the system prompt, calls Groq, and streams answer tokens and citations to the frontend using SSE.

`app/rag.py` creates text embeddings and queries pgvector across both structured reference knowledge and chunks from the sports JSON data files.

### Data and storage

PostgreSQL stores normalized sports material, learning content, and vector embeddings. The pgvector extension enables semantic search over those records.

The migrations live in `backend/migrations/`. `scripts/seed.py` imports the curated source data. `scripts/embed.py` turns data documents into searchable chunks and stores their embeddings. `scripts/migrate.py` applies migrations.

The timestamped event, commentary, and tactics JSON files remain the source of truth for replay timing and tactical selection. The database copy supports search and Coach answers; runtime timeline code also reads those JSON files.

## Repository layout

```text
GamePulse/
├── README.md
├── .gitignore
├── Videos/                         # Local video files; ignored by Git
├── backend/
│   ├── main.py                     # FastAPI application
│   ├── .env.example                # Safe configuration template
│   ├── docker-compose.yml          # PostgreSQL + pgvector service
│   ├── requirements.txt
│   ├── app/
│   │   ├── ai.py                   # Retrieval-augmented Coach
│   │   ├── config.py               # Environment configuration
│   │   ├── rag.py                  # Vector retrieval
│   │   ├── db.py                   # PostgreSQL connection helper
│   │   ├── stream_clock.py         # Shared looping clock
│   │   ├── routers/
│   │   └── commentry/              # Match timeline and LiveKit worker
│   ├── data/                       # Curated JSON match/lesson source data
│   ├── migrations/
│   └── scripts/
└── frontend/
    ├── package.json
    ├── index.html
    └── src/
        ├── App.jsx
        ├── api.js
        ├── useLiveCommentary.js
        └── components/
```

The spelling `commentry` is present in the existing Python package and import paths. Keep that directory name stable unless updating all imports together.

## Requirements

- Python 3.10 or newer.
- Node.js compatible with the Vite version in `frontend/package.json`.
- Docker Desktop or another Docker Compose installation.
- A Groq API key for generated AI Coach responses and generated voice lines.
- LiveKit credentials for browser-to-worker commentary audio.
- Local MP4 files for the three stream entries.

The app can start without cloud commentary credentials, but those features need valid Groq and LiveKit configuration to provide generated audio and answers.

## Local setup

### 1. Start PostgreSQL

Open a terminal at the repository root, then run:

```powershell
cd backend
docker compose up -d db
```

The compose file maps PostgreSQL's container port `5432` to host port `5433`. Use `localhost:5433` in the local backend's `DATABASE_URL`.

### 2. Configure the backend

Copy the sample environment file and fill in your own service credentials:

```powershell
Copy-Item .env.example .env
```

Set `DATABASE_URL` to the local Docker database. Set `GROQ_API_KEY` for text generation. For LiveKit Cloud, use the Cloud project's secure `wss://` URL, API key, and API secret. Never commit `.env` or paste real secrets into source.

Create and activate a Python environment, then install requirements:

```powershell
python -m venv venv
venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

Apply the database migrations and seed the structured data:

```powershell
python -m scripts.migrate
python -m scripts.seed
python -m scripts.embed
```

The embedding model is downloaded on first use unless it is already cached. Keep the process online for that initial download, or prepare the model cache before enabling offline mode.

Start the API from the `backend` directory:

```powershell
uvicorn main:app --reload --port 8000
```

The interactive API documentation is available at `http://localhost:8000/docs`.

### 3. Add local video assets

The API's stream catalog references `Cricket.mp4`, `Football.mp4`, and `Kabbadi.mp4`. The files are local assets and are ignored by Git because they can be large and may have separate distribution rights.

Place the files in the directory mounted by `backend/main.py` (`backend/videos`) or update that mount and the project assets to use a single consistent location. The repository currently has a root `Videos/` folder; confirm the mount path matches your local files before expecting `/stream/...` URLs to work.

### 4. Start the frontend

In a second terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. The frontend uses `http://localhost:8000` by default. Set `VITE_API_URL` in a local frontend environment file when the API uses a different URL.

## Database and sports data

### Database lifecycle

The Docker Compose service starts PostgreSQL with pgvector and persists database files in the named `pgdata` volume. Stopping the service does not remove data.

The example Compose credentials are for local development only. Change them for any shared or deployed environment and keep credentials outside version control.

### Migrations and import jobs

`001_init.sql` creates normalized sports knowledge and embedding tables. `002_match_data_documents.sql` adds storage for source JSON documents and their searchable vector chunks.

The migration script tracks applied files in `schema_migrations`. The seed job can be run again to refresh stored data. The embed job upserts document chunks and may take time on first use while it creates embeddings.

### Source data organization

Sports source data is kept under `backend/data/`. Each sport has timestamped commentary, event, and tactic material. Learning and rules material is also available as sport-level JSON data.

Use consistent second-based or `MM:SS` time values for each event range. Make sure ranges are positive, ordered, and refer to the same video used by that stream. The backend normalizes the supported formats when loading timelines.

When a tactic begins, the live board selects it at and after its start time. It stays visible during quiet intervals until a newer tactic begins. This preserves context for viewers who open the panel between recorded moments.

## API reference

All endpoints below use the backend origin, normally `http://localhost:8000`.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/streams` | List stream metadata and video URLs |
| `GET` | `/api/streams/{id}/time` | Get shared loop position for a video duration |
| `GET` | `/api/sports` | List supported sports |
| `GET` | `/api/sports/{slug}/roadmap` | Load ordered learning modules and topics |
| `GET` | `/api/sports/{slug}/rules` | Load sport rule summaries and sources |
| `GET` | `/api/sports/{slug}/positions` | Load playing positions and roles |
| `GET` | `/api/sports/{slug}/concepts` | Load sport terms and examples |
| `GET` | `/api/sports/{slug}/animations` | Load animated lesson scenes |
| `POST` | `/api/sports/ask` | Retrieve relevant sports knowledge chunks |
| `POST` | `/api/ai/chat` | Stream a grounded Coach response using SSE |
| `POST` | `/api/commentary/session` | Start a LiveKit voice commentary session |
| `POST` | `/api/commentary/session/{room}/stop` | Stop a commentary worker session |
| `GET` | `/api/commentary/timeline/{sport}` | Inspect normalized timestamped commentary |
| `GET` | `/api/commentary/tactics/{sport}/live` | Get the tactical snapshot for a video time |
| `GET` | `/api/notifications/live` | Get current alerts and stream recommendations |
| `GET` | `/api/notifications/stream` | Subscribe to radar and alerts over SSE |

### Shared stream clock

Call `/api/streams/{id}/time?duration_seconds=600` after the video metadata is loaded. The response includes `current_time_seconds`, `duration_seconds`, and `server_time_seconds`. Set the HTML video `currentTime` to the returned time.

The backend clock is based on server process start. Restarting the backend starts a new shared epoch. The player should use the returned duration of its own video rather than hardcoding a duration.

### Live tactics request

The tactics endpoint accepts `stream_id` and `duration_seconds`. Provide `current_time_seconds` when the player's current position is available. The server constrains that time to the video duration and returns the matching snapshot without requiring the frontend to understand internal event IDs.

### Coach request context

The chat request contains a list of user and assistant messages plus a `context` object. While watching, the frontend supplies the sport, stream title, page, and `video_time_seconds`. The backend builds recent match context from that time.

Answers arrive as SSE events. The frontend handles `sources`, `token`, `error`, and completion events and renders citations next to the response.

## Configuration

| Variable | Purpose | Example/default |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection URL | Local Docker: `localhost:5433` |
| `EMBED_MODEL` | Sentence-transformer model identifier | `sentence-transformers/all-MiniLM-L6-v2` |
| `GROQ_API_KEY` | API credential for Groq | Set privately in `backend/.env` |
| `GROQ_MODEL` | Text-generation model | `openai/gpt-oss-120b` |
| `LIVEKIT_URL` | LiveKit WebSocket URL | Local or Cloud `ws://` / `wss://` |
| `LIVEKIT_API_KEY` | LiveKit project key | Set privately in `backend/.env` |
| `LIVEKIT_API_SECRET` | LiveKit project secret | Set privately in `backend/.env` |
| `VITE_API_URL` | Backend origin used by Vite | `http://localhost:8000` |

`backend/.env.example` is a template, not a secret store. The root `.gitignore` excludes `.env` variants while preserving example and sample templates.

## Frontend behavior

### Navigation and screens

The home view cycles through available stream cards. Selecting a card opens its player. A sport can also be selected in the learning hub. The navbar provides home/back navigation, Coach access, and the notifications drawer.

### Player feature panel

The split layout presents a video region and a feature panel. The panel offers AI commentary, tactical visuals, and the beginner roadmap. Coach opens from the navbar and occupies this same panel while a stream is active.

The commentary control first asks the user to enable voice. Once enabled, the viewer can choose the voice's explanatory style. Captions are displayed in the commentary panel; the source video audio is ducked while commentary is active.

### Notifications

The notification drawer subscribes to the backend SSE route while open. Radar updates refresh the match summary. High-priority alerts are displayed when new timestamped events occur. Closing the drawer releases its active subscription.

### Accessibility and responsive layout

Controls use semantic buttons, accessible labels, and visible focus states. Feature panels adapt to narrow screens by stacking the player and panel. Motion effects use Framer Motion and should remain secondary to readable content.

## Backend behavior

### Sport timeline loading

The timeline loader reads match data and normalizes each sport's supported JSON formats into timestamped beats. It associates commentary and match events with the relevant time ranges and caches loaded data using file versions.

### Voice commentary flow

The commentary router issues a viewer token and starts a worker for a sport and mode. The worker connects to LiveKit, listens for mode changes, checks the current shared playback time, and sends speech audio and caption data at match moments. The browser stops the session when commentary is disabled or the player is closed.

### Tactical snapshot flow

The tactical engine selects the latest tactic whose start time is at or before the requested playback position. It prepares a sport-specific map and feed from the source event, tactic details, and match phase. The selection is independent of whether a tactic's display interval has just elapsed.

### Retrieval-augmented Coach flow

The embedding model converts the question into a vector. PostgreSQL/pgvector retrieves matching reference and sports-data chunks. When live video context is available, timestamped material from the preceding 60 seconds is added too.

The backend sends the question, recent history, and retrieved context to Groq. It streams generated text and source metadata to the frontend. If the service is not configured or the provider fails, the API emits a readable error event.

### Notifications flow

Notification timelines are normalized by sport and queried around the shared clock. The service evaluates current moments and recommendations, then streams radar state and newly observed high-priority alerts to connected browsers.

## Troubleshooting

### Frontend cannot reach the API

Confirm that Uvicorn is listening on port `8000` and that `VITE_API_URL` points to the same origin. Check the browser console and FastAPI logs for CORS or connection errors.

### PostgreSQL connection is refused

Check `docker compose ps` from `backend/`. The local Compose mapping uses host port `5433`; update `DATABASE_URL` if your local configuration uses a different port. Ensure the database container is healthy before running migrations.

### The Coach has no relevant sources

Run migrations, seed the data, and embed the documents. Verify the selected sport slug and database connection. The first model use may need network access to download the embedding model.

### LiveKit commentary connects but no sound plays

Confirm that the backend and browser use the same LiveKit project URL and valid credentials. Browser audio may require a user click. Check the session response, LiveKit worker logs, browser audio permissions, and whether an audio track was published to the room.

### Video does not load

Ensure the local video files exist in the directory served by the `/stream` mount. Verify filename capitalization and the `stream_url` returned by `/api/streams`. The repository's root `Videos/` directory may need to be copied to or configured as `backend/videos/`.

### Tactics do not match the visible moment

Check that the player sends its current time, that the sport slug matches the data directory, and that the event ranges use the same timeline as the video. Inspect `/api/commentary/timeline/{sport}` and the live tactics endpoint.

### Embeddings fail on first run

Check internet access and available disk space for the model cache. Once cached, the embed script can use the installed local model. Ensure the model embedding dimension matches the vector column configured by the migrations.

## Development notes

### Useful commands

```powershell
# Backend (run inside backend/)
uvicorn main:app --reload --port 8000
python -m scripts.migrate
python -m scripts.seed
python -m scripts.embed

# Frontend (run inside frontend/)
npm run dev
npm run build
npm run lint
```

### Data editing checklist

1. Edit the source JSON for the correct sport.
2. Keep event and tactic timestamps aligned with the matching video.
3. Validate that each interval has a start before its end.
4. Keep player names, phases, summaries, and recommendations factual.
5. Re-run seed and embedding jobs when changing searchable data.
6. Restart or reload the backend when changing runtime timeline files.
7. Open the timeline and tactics endpoints to inspect normalized output.

### Git and local assets

The root `.gitignore` excludes virtual environments, Node dependencies, build output, environment secrets, caches, local databases, and video files. Keep small, distributable source JSON and migrations in version control.

If a local video asset should be distributed, use a separate approved asset store or deployment process rather than committing multi-megabyte media files. Keep `.env.example` current when adding configuration variables, but leave real credentials only in untracked local environment files or a secrets manager.

### Operational limits

This repository is configured as a local development application. The sample Compose credentials, CORS origins, stream URLs, and in-memory LiveKit session registry need production-specific configuration before public deployment.

The stream clock resets when the backend process restarts. Commentary and analysis quality depends on the accuracy and coverage of the curated timestamped data. AI-generated answers can still be wrong; verify important rules against their official sources.

### Future extension points

- Add authenticated user preferences and saved learning progress.
- Add more stream sources without hardcoding stream IDs in the frontend.
- Add automated validation for timeline ranges and source references.
- Add per-session metrics for LiveKit connection and audio delivery health.
- Add an admin workflow for managing and reviewing sports data.
- Add API versioning before breaking changes to response contracts.
- Add production deployment configuration and managed secrets.
- Add end-to-end monitoring for the shared clock and notification stream.

## License and content

No license is declared here. Add a license file before redistributing the application or its source assets. Match footage, trademarks, and league content may have separate rights and are intentionally kept out of Git by default.
