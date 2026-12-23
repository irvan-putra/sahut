// Lint for the app and the check scripts. CI only; nothing here changes the page.
import js from "@eslint/js";
import globals from "globals";

// The rules that stop a failure going quiet, shared by every block below.
const failuresSurface = {
  "no-empty": ["error", { allowEmptyCatch: false }],
  "no-useless-catch": "error",
  "no-throw-literal": "error",
  "no-empty-function": "error",
};

export default [
  { ignores: ["node_modules/**", "coverage/**"] },
  {
    files: ["app/**/*.js"],
    languageOptions: {
      sourceType: "module",
      ecmaVersion: 2022,
      globals: { ...globals.browser },
    },
    rules: { ...js.configs.recommended.rules, ...failuresSurface },
  },
  {
    // This one runs inside the browser it drives, so it reads browser globals
    // as well as node's.
    files: ["tools/make-examples.mjs"],
    languageOptions: {
      sourceType: "module",
      ecmaVersion: 2022,
      globals: { ...globals.node, ...globals.browser },
    },
    rules: { ...js.configs.recommended.rules, ...failuresSurface },
  },
  {
    files: ["tests/**/*.js", "tools/**/*.mjs", "eslint.config.js"],
    languageOptions: {
      sourceType: "module",
      ecmaVersion: 2022,
      globals: { ...globals.node },
    },
    rules: { ...js.configs.recommended.rules, ...failuresSurface },
  },
];
