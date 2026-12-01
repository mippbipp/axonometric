import { defineConfig } from "vitest/config";

import WeightedShardSequencer from "./test/shard-sequencer.ts";

export default defineConfig({
  test: {
    hookTimeout: 30_000,
    isolate: false,
    sequence: { sequencer: WeightedShardSequencer },
    setupFiles: ["./test/browser-setup.ts"],
    testTimeout: 30_000,
  },
});
