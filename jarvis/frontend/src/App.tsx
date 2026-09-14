import { useEffect, useState } from "react";
import { loadSession, clearSession, type GatewaySession } from "./lib/api";
import { useGatewayWs } from "./lib/useGatewayWs";
import { LoginGate } from "./components/LoginGate";
import { ArcReactor } from "./components/ArcReactor";
import { RoomGrid } from "./components/RoomGrid";
import { DockerDeck } from "./components/DockerDeck";
import { CommandConsole } from "./components/CommandConsole";
import { StatusBar } from "./components/StatusBar";

export default function App() {
  const [session, setSession] = useState<GatewaySession | null>(() => loadSession());
  const [activity, setActivity] = useState(0);
  const gateway = useGatewayWs(session);

  const [aiOnline, setAiOnline] = useState(false);
  const [dockerOnline, setDockerOnline] = useState(false);

  useEffect(() => {
    if (!session) return;
    fetch(`${session.baseUrl}/api/status`, { headers: { Authorization: `Bearer ${session.accessKey}` } })
      .then((r) => r.json())
      .then((s) => {
        setAiOnline(Boolean(s.ai));
        setDockerOnline(Boolean(s.docker));
      })
      .catch(() => {});
  }, [session]);

  if (!session) return <LoginGate onConnected={setSession} />;

  return (
    <div className="min-h-screen px-4 py-3 max-w-7xl mx-auto">
      <div className="scanline-overlay" />
      <StatusBar connected={gateway.connected} ai={aiOnline} docker={dockerOnline} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mt-4">
        <div className="lg:col-span-1 flex flex-col items-center justify-start gap-4">
          <div className="w-64 h-64">
            <ArcReactor activity={activity} />
          </div>
          <button
            onClick={() => {
              clearSession();
              setSession(null);
            }}
            className="text-[10px] uppercase tracking-widest text-jarvis-cyan/30 hover:text-jarvis-red transition-colors"
          >
            Déconnecter la passerelle
          </button>
        </div>

        <div className="lg:col-span-2">
          <CommandConsole session={session} onActivity={setActivity} />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mt-4">
        <div className="lg:col-span-2">
          <RoomGrid session={session} entities={gateway.entities} />
        </div>
        <div className="lg:col-span-1">
          <DockerDeck session={session} containers={gateway.containers} />
        </div>
      </div>
    </div>
  );
}
