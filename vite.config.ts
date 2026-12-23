import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ command, mode }) => {
  const { VITE_BASE_PATH } = loadEnv(mode, ".", "VITE_");

  return {
    base: VITE_BASE_PATH || (command === "build" ? "/tww/" : "/"),
    plugins: [react()],
    build: {
      outDir: "dist",
      sourcemap: false,
    },
  };
});
