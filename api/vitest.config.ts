import { defineConfig } from "vitest/config";

// promoteMember.test.ts is the one test that talks to the REAL database (the one `pnpm dev` uses) and
// deletes every room, member and user in it. It is left out unless asked for on purpose:
//   RUN_DB_TESTS=1 pnpm exec vitest run src/modules/members/__tests__/promoteMember.test.ts
// (against a throwaway database, never the one with data you want to keep).
const dbTests = ["**/promoteMember.test.ts"];

export default defineConfig({
  test: {
    environment: "node",
    globals: false,
    exclude: [...(process.env["RUN_DB_TESTS"] === "1" ? [] : dbTests), "**/node_modules/**", "**/dist/**"],
  },
});
