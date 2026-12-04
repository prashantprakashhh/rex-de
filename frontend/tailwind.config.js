export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#0A0B0D", panel: "#121417", slot: "#1A1D22", line: "#262A33",
        gold: "#FFCE00", insignia: "#D4AF37", veto: "#DD0000", cleared: "#16A34A",
        paper: "#F4F4F5", muted: "#9CA3AF",
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "monospace"],
      },
    },
  },
};
