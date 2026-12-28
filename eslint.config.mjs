import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    ".next-demo/**",
    ".next-preview/**",
    ".next-auth-test/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    files: ["desktop/lib/**/*.{js,cjs}", "desktop/scripts/**/*.cjs", "desktop/main.js", "desktop/preload*.js"],
    languageOptions: { sourceType: "commonjs" },
    rules: {
      // Electron loads these entry points and their dependencies as CommonJS.
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  {
    files: ["components/ui/**/*.{ts,tsx}", "hooks/use-mobile.ts"],
    rules: {
      // These files are vendored verbatim from shadcn@4.17.0. Keep the
      // registry source intact while applying the stricter rules to Site code.
      "@typescript-eslint/no-unused-vars": "off",
      "react-hooks/purity": "off",
      "react-hooks/set-state-in-effect": "off",
    },
  },
]);

export default eslintConfig;
