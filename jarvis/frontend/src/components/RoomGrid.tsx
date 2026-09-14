import { HudFrame } from "./HudFrame";
import type { GatewaySession } from "../lib/api";
import { api } from "../lib/api";

interface Props {
  session: GatewaySession;
  entities: Record<string, any>;
}

const CONTROLLABLE_DOMAINS = ["light", "switch", "fan", "cover", "climate", "lock"];

function friendlyDomain(entityId: string) {
  return entityId.split(".")[0];
}

function isOn(state: any) {
  return ["on", "open", "unlocked", "heat", "cool", "playing"].includes(state?.state);
}

async function toggle(session: GatewaySession, entityId: string, currentlyOn: boolean) {
  const domain = friendlyDomain(entityId);
  if (domain === "lock") {
    await api.callService(session, "lock", currentlyOn ? "lock" : "unlock", { entity_id: entityId });
    return;
  }
  if (domain === "cover") {
    await api.callService(session, "cover", currentlyOn ? "close_cover" : "open_cover", { entity_id: entityId });
    return;
  }
  await api.callService(session, domain, currentlyOn ? "turn_off" : "turn_on", { entity_id: entityId });
}

export function RoomGrid({ session, entities }: Props) {
  const controllable = Object.values(entities).filter((e: any) =>
    CONTROLLABLE_DOMAINS.includes(friendlyDomain(e.entity_id))
  ) as any[];

  const sensors = Object.values(entities).filter((e: any) => friendlyDomain(e.entity_id) === "sensor").slice(0, 8) as any[];

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <HudFrame title="Contrôles" className="max-h-[46vh] overflow-y-auto">
        {controllable.length === 0 && <p className="text-jarvis-cyan/40 text-sm">Aucune entité détectée pour l'instant…</p>}
        <div className="grid grid-cols-2 gap-2">
          {controllable.map((e) => {
            const on = isOn(e);
            return (
              <button
                key={e.entity_id}
                onClick={() => toggle(session, e.entity_id, on)}
                className={`text-left px-3 py-2 border text-xs transition-colors ${
                  on
                    ? "border-jarvis-cyan bg-jarvis-cyan/10 text-jarvis-cyan shadow-glow-sm"
                    : "border-jarvis-cyan/20 text-jarvis-cyan/50 hover:border-jarvis-cyan/50"
                }`}
              >
                <div className="truncate font-semibold">{e.attributes?.friendly_name ?? e.entity_id}</div>
                <div className="uppercase tracking-widest text-[10px] opacity-70 mt-1">{e.state}</div>
              </button>
            );
          })}
        </div>
      </HudFrame>

      <HudFrame title="Capteurs" className="max-h-[46vh] overflow-y-auto">
        <div className="space-y-2">
          {sensors.map((e) => (
            <div key={e.entity_id} className="flex justify-between text-xs border-b border-jarvis-cyan/10 pb-1">
              <span className="text-jarvis-cyan/70 truncate">{e.attributes?.friendly_name ?? e.entity_id}</span>
              <span className="text-jarvis-cyan font-semibold">
                {e.state} {e.attributes?.unit_of_measurement ?? ""}
              </span>
            </div>
          ))}
          {sensors.length === 0 && <p className="text-jarvis-cyan/40 text-sm">Aucun capteur détecté.</p>}
        </div>
      </HudFrame>
    </div>
  );
}
