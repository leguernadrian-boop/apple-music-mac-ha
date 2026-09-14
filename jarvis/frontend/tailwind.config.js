/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        jarvis: {
          bg: "#020b12",
          panel: "#04141d",
          cyan: "#3ff0ff",
          blue: "#0af0ff",
          amber: "#ffb347",
          red: "#ff3b3b",
          dim: "#0d3a45",
        },
      },
      fontFamily: {
        display: ["Orbitron", "sans-serif"],
        mono: ["Share Tech Mono", "monospace"],
      },
      boxShadow: {
        glow: "0 0 20px rgba(63, 240, 255, 0.55), 0 0 60px rgba(63, 240, 255, 0.25)",
        "glow-sm": "0 0 8px rgba(63, 240, 255, 0.6)",
      },
      keyframes: {
        scan: { "0%": { backgroundPositionY: "0" }, "100%": { backgroundPositionY: "100px" } },
        pulseGlow: { "0%,100%": { opacity: 0.6 }, "50%": { opacity: 1 } },
      },
      animation: {
        scan: "scan 3s linear infinite",
        pulseGlow: "pulseGlow 2.4s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};
