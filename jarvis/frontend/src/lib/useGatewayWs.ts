import { useEffect, useRef, useState } from "react";
import type { GatewaySession } from "./api";

export interface GatewayState {
  entities: Record<string, any>;
  containers: any[];
  connected: boolean;
}

/** Connexion WebSocket temps réel vers la passerelle J.A.R.V.I.S. avec reconnexion auto. */
export function useGatewayWs(session: GatewaySession | null): GatewayState {
  const [state, setState] = useState<GatewayState>({ entities: {}, containers: [], connected: false });
  const retryRef = useRef(0);

  useEffect(() => {
    if (!session) return;
    let ws: WebSocket;
    let closedByEffect = false;
    let retryTimer: ReturnType<typeof setTimeout>;

    const wsUrl = session.baseUrl.replace(/^http/, "ws") + `/ws?token=${encodeURIComponent(session.accessKey)}`;

    const connect = () => {
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        retryRef.current = 0;
        setState((s) => ({ ...s, connected: true }));
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.type === "entities") setState((s) => ({ ...s, entities: msg.data }));
        if (msg.type === "docker") setState((s) => ({ ...s, containers: msg.data }));
      };

      ws.onclose = () => {
        setState((s) => ({ ...s, connected: false }));
        if (closedByEffect) return;
        const delay = Math.min(1000 * 2 ** retryRef.current, 15000);
        retryRef.current += 1;
        retryTimer = setTimeout(connect, delay);
      };

      ws.onerror = () => ws.close();
    };

    connect();

    return () => {
      closedByEffect = true;
      clearTimeout(retryTimer);
      ws?.close();
    };
  }, [session?.baseUrl, session?.accessKey]);

  return state;
}
