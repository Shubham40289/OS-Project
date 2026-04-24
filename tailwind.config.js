/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx,ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#09111f",
        slate: "#8fa6c1",
        ember: "#f97316",
        frost: "#d7e3f4",
        panel: "#0f1a2e",
        neon: "#8bffb7",
      },
      boxShadow: {
        glow: "0 25px 60px rgba(7, 14, 28, 0.45)",
      },
      fontFamily: {
        display: ["Space Grotesk", "sans-serif"],
        serif: ["Instrument Serif", "serif"],
        body: ["DM Sans", "sans-serif"],
      },
      backgroundImage: {
        grid:
          "linear-gradient(rgba(255,255,255,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.04) 1px, transparent 1px)",
      },
    },
  },
  plugins: [],
};
