import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import handler from "./api/index";
export default defineConfig(({ mode }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), ""));
  return {
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            react: ["react", "react-dom"],
            charts: ["recharts"],
            supabase: ["@supabase/supabase-js"],
          },
        },
      },
    },
    plugins: [
      react(),
      {
        name: "api",
        configureServer(server) {
          server.middlewares.use((req, res, next) => {
            if (
              req.url?.startsWith("/api/") ||
              req.url?.split("?")[0] === "/health"
            )
              void handler(req, res);
            else next();
          });
        },
      },
    ],
  };
});
