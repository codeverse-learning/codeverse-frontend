
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";

function phpWasmAssetPlugin() {
  return {
    name: "codeverse-php-wasm-assets",
    enforce: "pre",

    async resolveId(source, importer) {
      if (!importer) return null;

      const normalizedImporter =
        importer.replace(/\\/g, "/");

      if (
        normalizedImporter.includes(
          "/node_modules/@php-wasm/"
        ) &&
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

function phpParserBrowserPlugin() {
  return {
    name: "codeverse-php-parser-browser",
    enforce: "pre",

    transform(code, id) {
      const normalizedId = id.replace(/\\/g, "/");

      if (
        !normalizedId.includes(
          "/node_modules/php-parser/"
        )
      ) {
        return null;
      }

      if (!/\bprocess\.arch\b/.test(code)) {
        return null;
      }

      return {
        code: code.replace(
          /\bprocess\.arch\b/g,
          '"x64"'
        ),
        map: null,
      };
    },
  };
}

export default defineConfig({
  plugins: [
    phpWasmAssetPlugin(),
    phpParserBrowserPlugin(),
    react(),
    tailwindcss(),
  ],

  worker: {
    format: "iife",

    plugins: () => [
      phpWasmAssetPlugin(),
      phpParserBrowserPlugin(),
    ],
  },

  assetsInclude: [
    "**/*.wasm",
    "**/*.data",
    "**/*.dat",
    "**/*.tar",
    "**/*.pch",
  ],

  build: {
    rolldownOptions: {
      input: {
        main: resolve(
          import.meta.dirname,
          "index.html"
        ),

        phpSandbox: resolve(
          import.meta.dirname,
          "php-sandbox.html"
        ),
      },
    },
  },
});
