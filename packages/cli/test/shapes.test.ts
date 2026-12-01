import { shapes } from "@axonometric/contracts";
import { assert, describe, it } from "@effect/vitest";
import { Array as Arr, Effect, Order } from "effect";
import type { Page } from "playwright";

import { inPage } from "./browser.ts";
import { shapesMap } from "./fixtures.ts";
import { buildAndOpen } from "./harness.ts";

const builtPage = Effect.gen(function* () {
  const shapesMapFiles = yield* shapesMap;

  return yield* buildAndOpen(shapesMapFiles, "shapes");
});

const attributeOfAll = (page: Page, selector: string, name: string) =>
  inPage<Array<string>>(
    page,
    `Array.from(document.querySelectorAll(${JSON.stringify(selector)}), (element) => element.getAttribute(${JSON.stringify(name)}) ?? "")`
  );

const styleOf = (page: Page, id: string, property: string) =>
  inPage<string>(
    page,
    `getComputedStyle(document.querySelector('[data-structure="${id}"]')).${property}`
  );

const faceFillOf = (page: Page, id: string) =>
  inPage<string>(
    page,
    `getComputedStyle(document.querySelector('[data-structure="${id}"] [data-face]')).fill`
  );

const hatchOf = (page: Page, id: string) =>
  inPage<string>(
    page,
    `getComputedStyle(document.querySelector('[data-structure="${id}"] [data-hatch]')).display`
  );

const lookOf = Effect.fnUntraced(function* (page: Page, id: string) {
  return {
    dashes: yield* styleOf(page, id, "strokeDasharray"),
    face: yield* faceFillOf(page, id),
    hatch: yield* hatchOf(page, id),
    offMarks: yield* inPage<number>(
      page,
      `document.querySelectorAll('[data-structure="${id}"] [data-off-mark]').length`
    ),
    opacity: yield* styleOf(page, id, "opacity"),
    stroke: yield* styleOf(page, id, "stroke"),
  };
});

describe("shapes and statuses", () => {
  it.live("draws one structure of each shape", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { errors, page } = yield* builtPage;

        const drawn = yield* attributeOfAll(
          page,
          "[data-structure]",
          "data-shape"
        );

        assert.deepStrictEqual(
          Arr.sort(drawn, Order.String),
          Arr.sort([...shapes], Order.String)
        );
        assert.deepStrictEqual(errors, []);
      })
    )
  );

  it.live("draws each shape differently", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { page } = yield* builtPage;

        const outlines = yield* inPage<Array<string>>(
          page,
          `Array.from(document.querySelectorAll("[data-structure]"), (element) =>
            Array.from(element.querySelectorAll("*"), (child) =>
              child.tagName + "." + (child.getAttribute("class") ?? "")
            ).join(" ")
          )`
        );

        assert.lengthOf(new Set(outlines), shapes.length);
      })
    )
  );

  it.live("draws the document's folded corner and its crease", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { page } = yield* builtPage;

        const onTop = yield* inPage<{ crease: string; flap: string }>(
          page,
          `(() => {
            const fold = document.querySelector('[data-structure="document"] [data-fold]');
            const middleOf = (element) => {
              if (element.tagName === "line") {
                const box = element.getBoundingClientRect();

                return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
              }

              const corners = [...element.points].map((point) => new DOMPoint(point.x, point.y).matrixTransform(element.getScreenCTM()));

              return {
                x: corners.reduce((sum, { x }) => sum + x, 0) / corners.length,
                y: corners.reduce((sum, { y }) => sum + y, 0) / corners.length,
              };
            };
            const topAt = (element) => {
              const { x, y } = middleOf(element);
              const top = document.elementsFromPoint(x, y)[0];

              return top === element ? "itself" : top?.tagName ?? "nothing";
            };

            return {
              crease: topAt(fold.querySelector("line")),
              flap: topAt(fold.querySelector("polygon")),
            };
          })()`
        );

        assert.deepStrictEqual(onTop, { crease: "itself", flap: "itself" });
      })
    )
  );

  for (const view of ["iso", "plan"] as const) {
    it.live(
      `gives live, planned and off their own look in the ${view} view`,
      () =>
        Effect.scoped(
          Effect.gen(function* () {
            const { page } = yield* builtPage;

            if (view === "plan") {
              yield* Effect.promise(() =>
                page.locator('[data-view-toggle] [data-view="plan"]').click()
              );
              yield* Effect.promise(() =>
                page.locator('[data-walkthrough][data-view="plan"]').waitFor()
              );
            }

            const statusOf = yield* attributeOfAll(
              page,
              '[data-structure="box"], [data-structure="cards"], [data-structure="slab"]',
              "data-status"
            );

            const live = yield* lookOf(page, "box");
            const planned = yield* lookOf(page, "cards");
            const off = yield* lookOf(page, "slab");

            assert.deepStrictEqual(Arr.sort(statusOf, Order.String), [
              "live",
              "off",
              "planned",
            ]);
            assert.strictEqual(live.dashes, "none");
            assert.notStrictEqual(planned.dashes, "none");
            assert.strictEqual(off.dashes, "none");
            assert.strictEqual(planned.hatch, "none");
            assert.notStrictEqual(live.hatch, "none");
            assert.notStrictEqual(off.face, live.face);
            assert.notStrictEqual(off.face, planned.face);
            assert.strictEqual(off.stroke, live.stroke);
            assert.strictEqual(off.opacity, "1");
            assert.strictEqual(off.offMarks, 1);
            assert.strictEqual(live.offMarks, 0);
          })
        )
    );
  }

  it.live("names the status in the hover tooltip", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { page } = yield* builtPage;

        const tooltipOf = Effect.fnUntraced(function* (id: string) {
          yield* Effect.promise(() =>
            page.locator(`[data-structure="${id}"]`).hover()
          );

          return yield* Effect.promise(() =>
            page.locator(`[data-tooltip="${id}"] p`).first().textContent()
          );
        });

        assert.include(
          (yield* tooltipOf("slab")) ?? "",
          "Backend · Switched off"
        );
        assert.include((yield* tooltipOf("cards")) ?? "", "Tools · Planned");
      })
    )
  );
});
