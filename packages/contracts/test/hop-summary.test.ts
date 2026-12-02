import { assert, describe, it } from "@effect/vitest";

import { lineBreak, quoteText, summarizeHop } from "../src/index.ts";

const names = { hop: () => "unused", structure: (id: string) => id };

describe("a hop's summary", () => {
  it("stays on one line, quoting the label", () => {
    const label = "line one\nline `two`\u2028line three\rline four";

    const summary = summarizeHop(
      { action: "add", hop: { from: "a", id: "n1", label, to: "b" } },
      "item-1",
      names
    );

    assert.notMatch(summary, lineBreak);
    assert.include(summary, quoteText(label));
  });
});
