import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        include: ["tests/**/*.test.ts"],
        // Preserve the entire synthetic path in each HTTP comparison label.
        // The coverage checker must distinguish long, similar routes.
        taskTitleValueFormatTruncate: 512,
    },
});
