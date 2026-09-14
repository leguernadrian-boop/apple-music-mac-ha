import { useEffect, useState } from "react";

export function StatusBar({ connected, ai, docker }: { connected: boolean; ai: boolean; docker: boolean }) {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const Dot = ({ ok }: { ok: boolean }) => (
    <span className={`w-2 h-2 rounded-full inline-block ${ok ? "bg-jarvis-cyan animate-pulseGlow" : "bg-jarvis-red"}`} />
  );

  return (
    <div className="flex items-center justify-between px-2 py-2 text-xs uppercase tracking-widest text-jarvis-cyan/70">
      <div className="font-display text-jarvis-cyan glow-text tracking-[0.4em]">J.A.R.V.I.S.</div>
      <div className="flex items-center gap-5">
        <span className="flex items-center gap-2"><Dot ok={connected} /> Passerelle</span>
        <span className="flex items-center gap-2"><Dot ok={ai} /> IA locale</span>
        <span className="flex items-center gap-2"><Dot ok={docker} /> NAS Docker</span>
        <span>{now.toLocaleTimeString("fr-FR")}</span>
      </div>
    </div>
  );
}
