import js from "@eslint/js";
import globals from "globals";

const foundryGlobals = {
  Hooks: "readonly", CONFIG: "readonly", game: "readonly", foundry: "readonly",
  ui: "readonly", canvas: "readonly", Roll: "readonly", ChatMessage: "readonly",
  Actor: "readonly", Item: "readonly", fromUuid: "readonly", fromUuidSync: "readonly", Combat: "readonly", Handlebars: "readonly", CONST: "readonly", Sequencer: "readonly", Sequence: "readonly"
};

export default [
  { ignores: ["node_modules/", "dist/"] },
  js.configs.recommended,
  {
    files: ["**/*.mjs", "**/*.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: { ...globals.browser, ...foundryGlobals }
    }
  },
  {
    files: ["scripts/**", "tests/**", "*.config.mjs"],
    languageOptions: { globals: { ...globals.node } }
  }
];
