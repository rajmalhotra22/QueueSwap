import fs from "node:fs";
import { createHash } from "node:crypto";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
export default {
  plugins: [
    react(),
    tailwind(),
    {
      name: "queueswap-worker-version",
      writeBundle(options, bundle) {
        const path = options.dir + "/sw.js";
        const digest = createHash("sha256")
          .update(Object.keys(bundle).sort().join("|"))
          .update(fs.readFileSync(path));
        for (const asset of ["offline.html", "retry.js", "manifest.webmanifest", "icon192.png", "icon512.png"])
          digest.update(fs.readFileSync(options.dir + "/" + asset));
        const hash = digest.digest("hex").slice(0, 16);
        fs.writeFileSync(
          path,
          fs
            .readFileSync(path, "utf8")
            .replace(/queueswap-static-v\d+/, "queueswap-static-" + hash),
        );
      },
    },
  ],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes("/node_modules/framer-motion/") ||
            id.includes("/node_modules/motion-")
          )
            return "motion";
          if (
            id.includes("/node_modules/socket.io-client/") ||
            id.includes("/node_modules/engine.io-client/")
          )
            return "live";
        },
      },
    },
  },
};
