import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // A static export in Electron has no image optimiser, and covers come from app:// or data URIs.
      "@next/next/no-img-element": "off",
      // `const { id: _id, ...rest }` drops a field.
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "dist-electron/**",
    "dist-scripts/**",
    "release/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
