export const API = import.meta.env.VITE_API_URL || "http://localhost:8000";

export const toSlug = (cat = "") => cat.toLowerCase().replace("kabbadi", "kabaddi");

export const getJSON = async (path) => {
  const res = await fetch(`${API}${path}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

// Open the global coach from anywhere (optionally with a question)
export const openCoach = (question) =>
  window.dispatchEvent(new CustomEvent("gp:ask", { detail: { question } }));

// Streams Server-Sent Events from POST /api/ai/chat
export async function streamChat({ messages, context, signal, onSources, onToken, onError }) {
  const res = await fetch(`${API}/api/ai/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages, context }),
    signal,
  });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const frames = buf.split("\n\n");
    buf = frames.pop();
    for (const f of frames) {
      const ev = /event: (.+)/.exec(f)?.[1];
      const raw = /data: (.*)/s.exec(f)?.[1];
      if (!ev || raw === undefined) continue;
      const payload = JSON.parse(raw);
      if (ev === "sources") onSources?.(payload);
      else if (ev === "token") onToken?.(payload);
      else if (ev === "error") onError?.(payload);
    }
  }
}
