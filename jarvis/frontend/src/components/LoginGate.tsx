import { useState } from "react";
import { motion } from "framer-motion";
import { saveSession, type GatewaySession } from "../lib/api";

export function LoginGate({ onConnected }: { onConnected: (session: GatewaySession) => void }) {
  // En production, la passerelle est servie sous le même domaine (nginx proxifie /api et /ws) :
  // https://jarvis.maison-le-guern.com. En dev local (`npm run dev` sur le port 5173),
  // la passerelle tourne séparément sur le port 4400.
  const [baseUrl, setBaseUrl] = useState(
    window.location.port === "5173" ? window.location.origin.replace(":5173", ":4400") : window.location.origin
  );
  const [accessKey, setAccessKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  async function connect() {
    setChecking(true);
    setError(null);
    const session = { baseUrl: baseUrl.replace(/\/$/, ""), accessKey };
    try {
      const res = await fetch(`${session.baseUrl}/api/status`, {
        headers: { Authorization: `Bearer ${accessKey}` },
      });
      if (!res.ok) throw new Error("Authentification refusée");
      saveSession(session);
      onConnected(session);
    } catch {
      setError("Connexion impossible — vérifie l'URL de la passerelle et la clé d'accès.");
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
        className="hud-panel w-full max-w-md p-8"
      >
        <h1 className="font-display text-2xl text-jarvis-cyan glow-text mb-1 tracking-widest">J.A.R.V.I.S.</h1>
        <p className="text-xs text-jarvis-cyan/50 mb-6 uppercase tracking-widest">Maison Le Guern — Accès sécurisé</p>

        <label className="block text-xs uppercase tracking-widest text-jarvis-cyan/60 mb-1">Passerelle</label>
        <input
          className="w-full bg-black/40 border border-jarvis-cyan/30 px-3 py-2 mb-4 text-jarvis-cyan outline-none focus:border-jarvis-cyan"
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
          placeholder="https://jarvis.maison-le-guern.com"
        />

        <label className="block text-xs uppercase tracking-widest text-jarvis-cyan/60 mb-1">Clé d'accès</label>
        <input
          type="password"
          className="w-full bg-black/40 border border-jarvis-cyan/30 px-3 py-2 mb-6 text-jarvis-cyan outline-none focus:border-jarvis-cyan"
          value={accessKey}
          onChange={(e) => setAccessKey(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && connect()}
          placeholder="JARVIS_ACCESS_KEY"
        />

        {error && <p className="text-jarvis-red text-xs mb-4">{error}</p>}

        <button
          onClick={connect}
          disabled={checking || !accessKey}
          className="w-full border border-jarvis-cyan text-jarvis-cyan uppercase tracking-widest py-2 hover:bg-jarvis-cyan/10 disabled:opacity-40 transition-colors"
        >
          {checking ? "Connexion…" : "Initialiser"}
        </button>
      </motion.div>
    </div>
  );
}
