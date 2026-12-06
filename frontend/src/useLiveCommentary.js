import { useCallback, useEffect, useRef, useState } from "react";
import { API } from "./api";

const encode = (message) => new TextEncoder().encode(JSON.stringify(message));

export function useLiveCommentary({ enabled, sport, mode, videoRef }) {
  const roomRef = useRef(null);
  const connectedRef = useRef(false);
  const modeRef = useRef(mode);
  const [sessionStatus, setSessionStatus] = useState("off");
  const [error, setError] = useState("");
  const [caption, setCaption] = useState(null);
  const [transcript, setTranscript] = useState([]);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [audioTrackPresent, setAudioTrackPresent] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [activeWordIndex, setActiveWordIndex] = useState(-1);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const audioRootRef = useRef(null);
  const wordTimingsRef = useRef(null);
  const speechStartedAtRef = useRef(null);

  const status = enabled ? sessionStatus : "off";

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  const publish = useCallback(async (message) => {
    const room = roomRef.current;
    if (!room || !connectedRef.current) return;
    try {
      await room.localParticipant.publishData(encode(message), { reliable: true });
    } catch (publishError) {
      console.warn("LiveKit data publish failed:", publishError);
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    let disposed = false;
    let session = null;
    let room = null;
    let sessionStopped = false;
    let audioContext = null;
    let analyserFrame = 0;
    const attachedTracks = new Set();
    const audioRoot = audioRootRef.current;

    const stopAudioMeter = () => {
      if (analyserFrame) window.cancelAnimationFrame(analyserFrame);
      analyserFrame = 0;
      if (audioContext) audioContext.close().catch(() => {});
      audioContext = null;
      setSpeaking(false);
    };

    const monitorSpeech = (track) => {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass || !track.mediaStreamTrack) return;
      stopAudioMeter();
      try {
        audioContext = new AudioContextClass();
        const analyser = audioContext.createAnalyser();
        analyser.fftSize = 512;
        const source = audioContext.createMediaStreamSource(new MediaStream([track.mediaStreamTrack]));
        source.connect(analyser);
        const samples = new Uint8Array(analyser.fftSize);
        audioContext.resume().catch(() => {});

        const sample = () => {
          if (disposed || !audioContext) return;
          analyser.getByteTimeDomainData(samples);
          let energy = 0;
          for (const value of samples) {
            const centered = (value - 128) / 128;
            energy += centered * centered;
          }
          const level = Math.sqrt(energy / samples.length);
          const isSpeaking = level > 0.025;
          setSpeaking((current) => (current !== isSpeaking ? isSpeaking : current));
          if (isSpeaking && speechStartedAtRef.current === null) {
            speechStartedAtRef.current = performance.now();
          }
          const timing = wordTimingsRef.current;
          if (isSpeaking && Array.isArray(timing?.words) && speechStartedAtRef.current !== null) {
            const elapsed = (performance.now() - speechStartedAtRef.current) / 1000;
            let wordIndex = -1;
            timing.words.forEach((word, index) => {
              if (elapsed >= word.start_seconds) wordIndex = index;
            });
            setActiveWordIndex((current) => current === wordIndex ? current : wordIndex);
          }
          analyserFrame = window.requestAnimationFrame(sample);
        };
        sample();
      } catch (meterError) {
        console.warn("Could not monitor AI audio level:", meterError);
      }
    };

    const stopBackendSession = () => {
      if (!session?.room_name || sessionStopped) return;
      sessionStopped = true;
      fetch(`${API}/api/commentary/session/${encodeURIComponent(session.room_name)}/stop`, {
        method: "POST",
      }).catch(() => {});
    };

    const onTrackSubscribed = (track) => {
      if (track.kind !== "audio" || !audioRoot) return;
      const element = track.attach();
      element.autoplay = true;
      element.muted = false;
      element.volume = 1;
      element.controls = false;
      audioRoot.appendChild(element);
      attachedTracks.add(track);
      setAudioTrackPresent(true);
      monitorSpeech(track);
      element.play()
        .then(() => setAudioBlocked(false))
        .catch(() => setAudioBlocked(true));
    };

    const onTrackUnsubscribed = (track) => {
      track.detach().forEach((element) => element.remove());
      attachedTracks.delete(track);
      if (attachedTracks.size === 0) stopAudioMeter();
      if (attachedTracks.size === 0) setAudioTrackPresent(false);
    };

    const onDataReceived = (payload, participant) => {
      try {
        const message = JSON.parse(new TextDecoder().decode(payload));
        if (message.type === "COMMENTARY_WORD_TIMINGS") {
          wordTimingsRef.current = message;
          setActiveWordIndex(-1);
          return;
        }
        if (message.type === "COMMENTARY_ERROR" || message.type === "VOICE_ERROR") {
          setError(message.message || "The AI commentator could not produce voice audio.");
          return;
        }
        if (message.type !== "COMMENTARY_BEAT" || !message.text) return;
        setError("");
        wordTimingsRef.current = null;
        speechStartedAtRef.current = null;
        setActiveWordIndex(-1);
        const beat = {
          ...message,
          speaker: participant?.name || "GamePulse AI",
          receivedAt: Date.now(),
        };
        setCaption(beat);
        setTranscript((previous) => [...previous.slice(-7), beat]);
      } catch (parseError) {
        console.warn("Could not read commentary caption:", parseError);
      }
    };

    const start = async () => {
      setSessionStatus("connecting");
      setError("");
      setCaption(null);
      setTranscript([]);
      setAudioTrackPresent(false);
      setSpeaking(false);
      wordTimingsRef.current = null;
      speechStartedAtRef.current = null;
      setActiveWordIndex(-1);
      setAudioUnlocked(false);
      setAudioBlocked(false);
      try {
        const { Room, RoomEvent } = await import("livekit-client");
        const response = await fetch(`${API}/api/commentary/session`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sport, mode: modeRef.current }),
        });
        if (!response.ok) {
          const detail = await response.json().catch(() => ({}));
          throw new Error(detail.detail || `Commentary setup failed (${response.status})`);
        }

        session = await response.json();
        if (disposed) {
          stopBackendSession();
          return;
        }

        room = new Room();
        roomRef.current = room;
        room.on(RoomEvent.TrackSubscribed, onTrackSubscribed);
        room.on(RoomEvent.TrackUnsubscribed, onTrackUnsubscribed);
        room.on(RoomEvent.DataReceived, onDataReceived);
        room.on(RoomEvent.AudioPlaybackStatusChanged, (canPlayAudio) => {
          setAudioBlocked(!canPlayAudio);
        });
        room.on(RoomEvent.Disconnected, () => {
          connectedRef.current = false;
          setAudioTrackPresent(false);
          if (!disposed) {
            setSessionStatus("error");
            setError("The commentary connection was lost.");
          }
        });

        await room.connect(session.livekit_url, session.token);
        if (disposed) return;

        connectedRef.current = true;
        setAudioBlocked(!room.canPlaybackAudio);
        setSessionStatus("connected");
        await publish({ type: "SET_MODE", mode: modeRef.current });
        const video = videoRef.current;
        if (video) await publish({ type: "SYNC_TIME", current_time: video.currentTime });
      } catch (connectionError) {
        connectedRef.current = false;
        if (room) await room.disconnect().catch(() => {});
        roomRef.current = null;
        stopBackendSession();
        if (!disposed) {
          setSessionStatus("error");
          setError(connectionError.message || "Could not connect AI commentary.");
        }
      }
    };

    start();

    return () => {
      disposed = true;
      connectedRef.current = false;
      if (roomRef.current === room) roomRef.current = null;
      attachedTracks.forEach((track) => track.detach().forEach((element) => element.remove()));
      stopAudioMeter();
      wordTimingsRef.current = null;
      speechStartedAtRef.current = null;
      audioRoot?.replaceChildren();
      if (room) room.disconnect().catch(() => {});
      stopBackendSession();
    };
  }, [enabled, sport, publish, videoRef]);

  useEffect(() => {
    if (enabled && status === "connected") publish({ type: "SET_MODE", mode });
  }, [enabled, mode, publish, status]);

  useEffect(() => {
    if (!enabled || status !== "connected") return undefined;
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (video && Number.isFinite(video.currentTime)) {
        publish({ type: "SYNC_TIME", current_time: video.currentTime });
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [enabled, publish, status, videoRef]);

  useEffect(() => {
    if (!caption) return undefined;
    const timer = window.setTimeout(() => setCaption(null), 9000);
    return () => window.clearTimeout(timer);
  }, [caption]);

  const enableAudio = useCallback(async () => {
    try {
      const room = roomRef.current;
      if (!room) return;
      await room.startAudio();
      const audioElements = audioRootRef.current?.querySelectorAll("audio") || [];
      await Promise.all(Array.from(audioElements, (element) => element.play()));
      setAudioUnlocked(true);
      setAudioBlocked(false);
    } catch (audioError) {
      console.warn("Could not enable LiveKit audio:", audioError);
      setAudioBlocked(true);
    }
  }, []);

  return {
    status,
    error,
    caption: enabled ? caption : null,
    transcript: enabled ? transcript : [],
    audioRootRef,
    audioBlocked: enabled && audioBlocked,
    audioTrackPresent: enabled && audioTrackPresent,
    speaking: enabled && speaking,
    activeWordIndex: enabled ? activeWordIndex : -1,
    audioUnlocked: enabled && audioUnlocked,
    enableAudio,
  };
}
