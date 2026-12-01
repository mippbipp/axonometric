import { tagCharWidth } from "@axonometric/contracts";
import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Page } from "playwright";

import { inPage } from "./browser.ts";
import { pipelineMap } from "./fixtures.ts";
import { buildAndOpen } from "./harness.ts";

interface TagWidth {
  readonly id: string;
  readonly size: number;
  readonly text: string;
  readonly width: number;
}

const nameTags = (page: Page) =>
  inPage<ReadonlyArray<TagWidth>>(
    page,
    `[...document.querySelectorAll("[data-map-layer] [data-name-tag] text")].map((text) => ({
      id: text.parentElement.dataset.nameTag,
      text: text.textContent,
      width: text.getComputedTextLength(),
      size: parseFloat(getComputedStyle(text).fontSize),
    }))`
  );

const textWidths = (page: Page) =>
  inPage<ReadonlyArray<TagWidth>>(
    page,
    `(() => {
      const control = document.querySelector("[data-control='export']");
      const range = document.createRange();
      range.selectNodeContents(control);
      return [
        {
          id: "control:export",
          text: control.textContent.trim(),
          width: range.getBoundingClientRect().width,
          size: parseFloat(getComputedStyle(control).fontSize),
        },
        ...[...document.querySelectorAll("[data-map-layer] [data-hop-label]")]
          .filter((label) => getComputedStyle(label).visibility !== "hidden")
          .map((label) => ({
            id: "label:" + label.dataset.hopLabel,
            text: label.textContent,
            width: label.getComputedTextLength(),
            size: parseFloat(getComputedStyle(label).fontSize),
          })),
      ];
    })()`
  );

describe("the page's font", () => {
  it.live(
    "draws name tags, hop labels and controls at 0.6 em a character",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const pipelineMapFiles = yield* pipelineMap;

          const { errors, page } = yield* buildAndOpen(
            pipelineMapFiles,
            "flake-pipeline"
          );

          yield* Effect.promise(() =>
            page
              .locator('[data-chapter-rail] button[data-chapter="c-all"]')
              .click()
          );
          yield* Effect.promise(() =>
            page.evaluate("document.fonts.ready.then(() => undefined)")
          );

          const tags = yield* nameTags(page);

          assert.lengthOf(tags, 15);

          for (const tag of tags) {
            const expected = tag.text.length * 0.6 * tag.size;

            assert.closeTo(
              tag.width,
              expected,
              Math.max(1, expected * 0.005),
              `${tag.id} "${tag.text}"`
            );
          }

          const [control] = yield* textWidths(page);

          assert.isDefined(control);

          if (control !== undefined) {
            assert.closeTo(
              control.width,
              control.text.length * 0.6 * control.size,
              Math.max(1, control.text.length * 0.25),
              `${control.id} "${control.text}"`
            );
          }

          const checkLabels = (at: string) =>
            Effect.gen(function* () {
              const [, ...shown] = yield* textWidths(page);

              assert.isAtLeast(shown.length, 2, at);

              for (const label of shown) {
                const expected = label.text.length * 0.6 * label.size;

                assert.closeTo(
                  label.width,
                  expected,
                  Math.max(1, expected * 0.005),
                  `${label.id} "${label.text}" ${at}`
                );
              }
            });

          yield* checkLabels("at fit");

          const box = yield* Effect.promise(() =>
            page.locator("svg[data-scale]").boundingBox()
          );

          const onScreen = yield* inPage<number>(
            page,
            `(() => {
              const label = document.querySelector("[data-map-layer] [data-hop-label]");
              return parseFloat(getComputedStyle(label).fontSize) * label.getScreenCTM().a;
            })()`
          );

          assert.isNotNull(box);

          if (box !== null) {
            yield* Effect.promise(() =>
              page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
            );
          }

          yield* Effect.promise(() =>
            page.mouse.wheel(0, -Math.log(9.25 / onScreen) / 0.0015)
          );
          yield* Effect.promise(() =>
            page.waitForFunction(
              `(() => {
                const label = document.querySelector("[data-map-layer] [data-hop-label]");
                return Math.abs(parseFloat(getComputedStyle(label).fontSize) * label.getScreenCTM().a - 9.25) < 0.05;
              })()`,
              undefined,
              { timeout: 5000 }
            )
          );
          yield* checkLabels("at 9.25 px on screen");

          for (const tag of yield* nameTags(page)) {
            const expected = tag.text.length * 0.6 * tag.size;

            assert.closeTo(
              tag.width,
              expected,
              Math.max(1, expected * 0.005),
              `${tag.id} "${tag.text}" zoomed in`
            );
          }

          assert.closeTo(tagCharWidth, 7.2, 0.01);
          assert.deepStrictEqual(errors, []);
        })
      ),
    60_000
  );

  it.live(
    "draws every character it embeds, and the ones the editor's text uses, at 0.6 em",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const pipelineMapFiles = yield* pipelineMap;

          const { page } = yield* buildAndOpen(
            pipelineMapFiles,
            "flake-pipeline"
          );

          const odd = yield* inPage<ReadonlyArray<string>>(
            page,
            `(async () => {
              await document.fonts.load("20px 'Liberation Mono'", "a");
              const canvas = document.createElement("canvas").getContext("2d");
              canvas.font = "20px 'Liberation Mono'";
              const ranges = [[0x20, 0x7e], [0xa0, 0xac], [0xae, 0xff], [0x100, 0x17f], [0x2550, 0x256c]];
              const singles = [..."·×–…›←↑→↓−²─│┌┐└┘├┤┬┴┼"].map((c) => c.codePointAt(0));
              const codes = [...ranges.flatMap(([from, to]) => Array.from({ length: to - from + 1 }, (_, i) => from + i)), ...singles];
              return codes.flatMap((code) => {
                const width = canvas.measureText(String.fromCodePoint(code)).width;
                return Math.abs(width - 12) > 0.05 ? [code.toString(16) + ":" + width] : [];
              });
            })()`
          );

          assert.deepStrictEqual(odd, []);
        })
      ),
    60_000
  );
});
