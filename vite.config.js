import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";

function phpWasmAssetPlugin() {
  return {
    name: "codeverse-php-wasm-assets",
    enforce: "pre",

    async resolveId(source, importer) {
      if (!importer) {
        return null;
      }

      const normalizedImporter = importer.replace(/\\/g, "/");

      if (
        normalizedImporter.includes("/node_modules/@php-wasm/") &&
        /\.(wasm|dat|data)$/.test(source)
      ) {
        return this.resolve(
          `${source}?url`,
          importer,
          { skipSelf: true }
        );
      }

      return null;
    },
  };
}

export default defineConfig({
  plugins: [
    phpWasmAssetPlugin(),
    react(),
    tailwindcss(),
  ],

  worker: {
    format: "iife",

    plugins: () => [
      phpWasmAssetPlugin(),
    ],
  },

  assetsInclude: [
    "**/*.wasm",
    "**/*.data",
    "**/*.dat",
  ],

  build: {
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),

        phpSandbox: resolve(
          import.meta.dirname,
          "php-sandbox.html"
        ),
      },
    },
  },
});