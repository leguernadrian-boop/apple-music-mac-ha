import { useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { HudFrame } from "./HudFrame";
import { useVoice } from "../lib/useVoice";
import { api, type GatewaySession } from "../lib/api";

interface LogEntry {
  role: "user" | "jarvis";
  text: string;
}

export function CommandConsole({
  session,
  onActivity,
}: {
  session: GatewaySession;
  onActivity: (level: number) => void;
}) {
  const [input, setInput] = useState("");
  const [log, setLog] = useState<LogEntry[]>([
    { role: "jarvis", text: "Systèmes en ligne. Je vous écoute." },
  ]);
  const conversationId = useRef<string | undefined>(undefined);

  async function send(text: string) {
    if (!text.trim()) return;
    setLog((l) => [...l, { role: "user", text }]);
    setInput("");
    onActivity(1);
    try {
      const result = await api.converse(session, text, conversationId.current);
      conversationId.current = result.conversationId;
      setLog((l) => [...l, { role: "jarvis", text: result.speech }]);
      speak(result.speech);
    } catch {
      const msg = "Connexion à l'agent impossible. Vérifiez l'intégration Assist / Ollama sur Home Assistant.";
      setLog((l) => [...l, { role: "jarvis", text: msg }]);
    } finally {
      onActivity(0);
    }
  }

  const { listening, supported, start, speak } = useVoice((transcript) => send(transcript));

  return (
    <HudFrame title="Console J.A.R.V.I.S." className="flex flex-col h-[46vh]">
      <div className="flex-1 overflow-y-auto space-y-2 mb-3 pr-1">
        <AnimatePresence initial={false}>
          {log.map((entry, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, x: entry.role === "user" ? 10 : -10 }}
              animate={{ opacity: 1, x: 0 }}
              className={`text-sm ${entry.role === "user" ? "text-jarvis-amber/90 text-right" : "text-jarvis-cyan glow-text"}`}
            >
              <span className="text-[10px] uppercase tracking-widest opacity-50 block">
                {entry.role === "user" ? "Vous" : "J.A.R.V.I.S."}
              </span>
              {entry.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <div className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && send(input)}
          placeholder="Tapez une commande…"
          className="flex-1 bg-black/40 border border-jarvis-cyan/30 px-3 py-2 text-sm outline-none focus:border-jarvis-cyan"
        />
        {supported && (
          <button
            onClick={start}
            className={`px-4 border ${listening ? "border-jarvis-red text-jarvis-red animate-pulseGlow" : "border-jarvis-cyan text-jarvis-cyan"}`}
            title="Commande vocale"
          >
            🎙
          </button>
        )}
        <button onClick={() => send(input)} className="px-4 border border-jarvis-cyan text-jarvis-cyan hover:bg-jarvis-cyan/10">
          Envoyer
        </button>
      </div>
    </HudFrame>
  );
}
