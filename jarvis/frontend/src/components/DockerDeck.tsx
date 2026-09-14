import { useState } from "react";
import { HudFrame } from "./HudFrame";
import { api, type GatewaySession } from "../lib/api";

interface Container {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  cpuPercent: number | null;
  memUsageMb: number | null;
  memLimitMb: number | null;
}

export function DockerDeck({ session, containers }: { session: GatewaySession; containers: Container[] }) {
  const [busy, setBusy] = useState<string | null>(null);

  async function run(id: string, action: "start" | "stop" | "restart") {
    setBusy(id);
    try {
      await api.containerAction(session, id, action);
    } finally {
      setBusy(null);
    }
  }

  return (
    <HudFrame title="NAS Synology DS225+ · Conteneurs Docker" className="max-h-[40vh] overflow-y-auto">
      {containers.length === 0 && (
        <p className="text-jarvis-cyan/40 text-sm">
          Passerelle Portainer non configurée ou aucun conteneur détecté. Voir jarvis/README.md.
        </p>
      )}
      <div className="space-y-2">
        {containers.map((c) => (
          <div key={c.id} className="flex items-center justify-between border border-jarvis-cyan/15 px-3 py-2 text-xs">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${c.state === "running" ? "bg-jarvis-cyan animate-pulseGlow" : "bg-jarvis-red"}`} />
                <span className="font-semibold text-jarvis-cyan truncate">{c.name}</span>
              </div>
              <div className="text-jarvis-cyan/40 truncate">{c.image}</div>
              {c.state === "running" && c.cpuPercent !== null && (
                <div className="text-jarvis-cyan/60">
                  CPU {c.cpuPercent}% · RAM {c.memUsageMb}/{c.memLimitMb} Mo
                </div>
              )}
            </div>
            <div className="flex gap-1 shrink-0">
              <button
                disabled={busy === c.id}
                onClick={() => run(c.id, c.state === "running" ? "stop" : "start")}
                className="border border-jarvis-cyan/40 px-2 py-1 hover:bg-jarvis-cyan/10 disabled:opacity-40"
              >
                {c.state === "running" ? "Stop" : "Start"}
              </button>
              <button
                disabled={busy === c.id}
                onClick={() => run(c.id, "restart")}
                className="border border-jarvis-cyan/40 px-2 py-1 hover:bg-jarvis-cyan/10 disabled:opacity-40"
              >
                Restart
              </button>
            </div>
          </div>
        ))}
      </div>
    </HudFrame>
  );
}
