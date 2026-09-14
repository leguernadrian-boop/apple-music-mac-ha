import { config, dockerEnabled } from "../config.js";
import { logger } from "../logger.js";

export interface ContainerSummary {
  id: string;
  name: string;
  image: string;
  state: string; // running, exited, paused...
  status: string; // "Up 3 days", "Exited (0) 2 hours ago"
  cpuPercent: number | null;
  memUsageMb: number | null;
  memLimitMb: number | null;
}

/**
 * Client Portainer — pilote les conteneurs Docker du NAS Synology DS225+
 * SANS exposer le socket Docker brut sur le réseau : Portainer fait
 * office de proxy authentifié (clé API) devant l'API Engine.
 *
 * Pré-requis côté NAS (voir jarvis/README.md) :
 *   1. Container Manager → installer la stack `portainer/portainer-ce`
 *   2. Créer une clé API dans Portainer (Mon compte → Jetons d'accès)
 */
class DockerGateway {
  private base = config.PORTAINER_BASE_URL?.replace(/\/$/, "");
  private endpointId = config.PORTAINER_ENDPOINT_ID;

  private headers() {
    return { "X-API-Key": config.PORTAINER_API_KEY ?? "", "Content-Type": "application/json" };
  }

  private dockerApi(path: string) {
    return `${this.base}/api/endpoints/${this.endpointId}/docker${path}`;
  }

  async listContainers(): Promise<ContainerSummary[]> {
    if (!dockerEnabled) return [];

    const res = await fetch(this.dockerApi("/containers/json?all=true"), { headers: this.headers() });
    if (!res.ok) throw new Error(`Portainer HTTP ${res.status}: ${await res.text()}`);

    type RawContainer = {
      Id: string;
      Names: string[];
      Image: string;
      State: string;
      Status: string;
    };
    const raw = (await res.json()) as RawContainer[];

    const stats = await Promise.all(
      raw.map((c) => (c.State === "running" ? this.statsFor(c.Id) : Promise.resolve(null)))
    );

    return raw.map((c, i) => ({
      id: c.Id,
      name: c.Names[0]?.replace(/^\//, "") ?? c.Id.slice(0, 12),
      image: c.Image,
      state: c.State,
      status: c.Status,
      cpuPercent: stats[i]?.cpuPercent ?? null,
      memUsageMb: stats[i]?.memUsageMb ?? null,
      memLimitMb: stats[i]?.memLimitMb ?? null,
    }));
  }

  private async statsFor(containerId: string): Promise<{ cpuPercent: number; memUsageMb: number; memLimitMb: number } | null> {
    try {
      const res = await fetch(this.dockerApi(`/containers/${containerId}/stats?stream=false`), {
        headers: this.headers(),
      });
      if (!res.ok) return null;
      const s = (await res.json()) as any;

      const cpuDelta = s.cpu_stats.cpu_usage.total_usage - s.precpu_stats.cpu_usage.total_usage;
      const sysDelta = s.cpu_stats.system_cpu_usage - s.precpu_stats.system_cpu_usage;
      const cpuCount = s.cpu_stats.online_cpus ?? s.cpu_stats.cpu_usage.percpu_usage?.length ?? 1;
      const cpuPercent = sysDelta > 0 ? (cpuDelta / sysDelta) * cpuCount * 100 : 0;

      return {
        cpuPercent: Math.round(cpuPercent * 10) / 10,
        memUsageMb: Math.round(s.memory_stats.usage / 1024 / 1024),
        memLimitMb: Math.round(s.memory_stats.limit / 1024 / 1024),
      };
    } catch (err) {
      logger.warn({ err, containerId }, "Impossible de lire les stats du conteneur");
      return null;
    }
  }

  async action(containerId: string, action: "start" | "stop" | "restart" | "pause" | "unpause"): Promise<void> {
    if (!dockerEnabled) throw new Error("Portainer non configuré");
    const res = await fetch(this.dockerApi(`/containers/${containerId}/${action}`), {
      method: "POST",
      headers: this.headers(),
    });
    if (!res.ok && res.status !== 304) throw new Error(`Action ${action} échouée: HTTP ${res.status}`);
  }

  async logs(containerId: string, tail = 200): Promise<string> {
    if (!dockerEnabled) return "";
    const res = await fetch(this.dockerApi(`/containers/${containerId}/logs?stdout=true&stderr=true&tail=${tail}`), {
      headers: this.headers(),
    });
    if (!res.ok) throw new Error(`Logs HTTP ${res.status}`);
    // Le flux Docker préfixe chaque ligne d'un en-tête binaire de 8 octets ; on le nettoie.
    const raw = await res.text();
    return raw.replace(/[\x00-\x08\x0e-\x1f]/g, "");
  }
}

export const dockerGateway = new DockerGateway();
