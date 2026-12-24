import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**", ".wrangler/**", ".cache/**", "public/**", "thoughts/**", "playwright-report/**", "test-results/**", "tests/fixtures/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["src/server/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", {
        paths: [{ name: "./sarvam/live", message: "Only src/server/sarvam/factory.ts may import the live client." }],
        patterns: [{ group: ["**/sarvam/live", "**/server/sarvam/live"], message: "Use the Sarvam factory, never the live client directly." }],
      }],
    },
  },
  {
    files: ["src/server/sarvam/factory.ts", "src/server/sarvam/live.ts", "tests/**/*.{ts,tsx}"],
    rules: { "no-restricted-imports": "off" },
  },
  {
    files: ["scripts/**/*.mjs", "tests/**/*.{ts,tsx}", "src/**/*.{ts,tsx}", "*.ts", "*.js", "*.mjs"],
    languageOptions: {
      globals: {
        process: "readonly", console: "readonly", Buffer: "readonly", URL: "readonly", URLSearchParams: "readonly",
        setTimeout: "readonly", clearTimeout: "readonly", setInterval: "readonly", clearInterval: "readonly",
        fetch: "readonly", Request: "readonly", Response: "readonly", Headers: "readonly", FormData: "readonly", Blob: "readonly",
        File: "readonly", atob: "readonly", btoa: "readonly", crypto: "readonly", TextEncoder: "readonly", TextDecoder: "readonly",
        AbortController: "readonly", DecompressionStream: "readonly", window: "readonly", document: "readonly", navigator: "readonly",
        localStorage: "readonly", sessionStorage: "readonly", HTMLElement: "readonly", HTMLMediaElement: "readonly", MediaRecorder: "readonly",
        KeyboardEvent: "readonly", Event: "readonly", BlobPart: "readonly", NodeJS: "readonly", structuredClone: "readonly", performance: "readonly",
      },
    },
  },
  {
    files: ["scripts/**/*.mjs", "src/**/*.{ts,tsx}", "tests/**/*.{ts,tsx}"],
    rules: { "@typescript-eslint/no-explicit-any": "off" },
  },
  { rules: { "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }] } },
);
