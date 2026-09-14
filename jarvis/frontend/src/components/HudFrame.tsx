import type { PropsWithChildren } from "react";

/** Panneau HUD avec coins découpés façon interface holographique. */
export function HudFrame({ title, children, className = "" }: PropsWithChildren<{ title: string; className?: string }>) {
  return (
    <div className={`hud-panel p-4 ${className}`}>
      <div className="hud-corner top-0 left-0 border-t-2 border-l-2" />
      <div className="hud-corner top-0 right-0 border-t-2 border-r-2" />
      <div className="hud-corner bottom-0 left-0 border-b-2 border-l-2" />
      <div className="hud-corner bottom-0 right-0 border-b-2 border-r-2" />
      <h2 className="hud-title mb-3 glow-text">{title}</h2>
      {children}
    </div>
  );
}
