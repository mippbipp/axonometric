import { assert, describe, it } from "@effect/vitest";

import { quoteText, summarizeHop } from "../src/index.ts";

const names = { hop: () => "unused", structure: (id: string) => id };

describe("a hop's summary", () => {
  it("stays on one line, quoting the label", () => {
    const label = "line one\nline `two`";

    const summary = summarizeHop(
      { action: "add", hop: { from: "a", id: "n1", label, to: "b" } },
      "item-1",
      names
    );

    assert.notInclude(summary, "\n");
    assert.include(summary, quoteText(label));
  });
});
