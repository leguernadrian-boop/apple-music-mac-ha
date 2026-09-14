import { Canvas, useFrame } from "@react-three/fiber";
import { Suspense, useRef } from "react";
import * as THREE from "three";

/** Anneau rotatif texturé procéduralement (pas de dépendance à des assets externes). */
function Ring({ radius, speed, color, thickness = 0.05, opacity = 0.9 }: { radius: number; speed: number; color: string; thickness?: number; opacity?: number }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame((_, delta) => {
    if (ref.current) ref.current.rotation.z += delta * speed;
  });
  return (
    <mesh ref={ref}>
      <torusGeometry args={[radius, thickness, 16, 96]} />
      <meshBasicMaterial color={color} transparent opacity={opacity} />
    </mesh>
  );
}

function Core({ pulse }: { pulse: number }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const s = 1 + Math.sin(clock.elapsedTime * 2.2) * 0.06 * (0.5 + pulse);
    ref.current.scale.setScalar(s);
  });
  return (
    <mesh ref={ref}>
      <icosahedronGeometry args={[0.55, 1]} />
      <meshBasicMaterial color="#8ff9ff" wireframe transparent opacity={0.9} />
    </mesh>
  );
}

/**
 * Réacteur Arc central du HUD — inspiré du cœur lumineux de J.A.R.V.I.S.
 * `activity` (0-1) accélère la rotation quand une commande est en cours de traitement.
 */
export function ArcReactor({ activity = 0 }: { activity?: number }) {
  return (
    <div className="relative w-full h-full">
      <Canvas camera={{ position: [0, 0, 4.2], fov: 45 }} gl={{ alpha: true, antialias: true }}>
        <Suspense fallback={null}>
          <ambientLight intensity={0.4} />
          <Core pulse={activity} />
          <Ring radius={0.85} speed={0.6 + activity * 1.5} color="#3ff0ff" />
          <Ring radius={1.15} speed={-0.4 - activity * 1.2} color="#0af0ff" thickness={0.03} opacity={0.6} />
          <Ring radius={1.5} speed={0.25 + activity * 0.8} color="#3ff0ff" thickness={0.02} opacity={0.35} />
        </Suspense>
      </Canvas>
      <div className="pointer-events-none absolute inset-0 rounded-full shadow-glow" />
    </div>
  );
}
