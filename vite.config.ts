import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import handler from "./api/index";
export default defineConfig(({ mode }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), ""));
  return {
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes("/node_modules/@supabase/")) return "supabase";
            if (/node_modules\/(react|react-dom|scheduler)\//.test(id))
              return "react";
            if (id.includes("/node_modules/recharts/")) return "charts";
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
