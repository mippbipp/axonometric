import {
  Array as Arr,
  Option,
  Order,
  Record as Rec,
  String as Str,
} from "effect";
import { BaseSequencer } from "vitest/node";
import type { TestSpecification } from "vitest/node";

export const fileSeconds = {
  "add-structure-big-map.test.ts": 152,
  "agent-changes-page.test.ts": 10,
  "connection-page.test.ts": 65,
  "drag-warnings-big-map.test.ts": 11,
  "edit-toggle.test.ts": 8,
  "editing.test.ts": 29,
  "export-command.test.ts": 27,
  "export-svg.test.ts": 5,
  "export.test.ts": 23,
  "focus-recovery.test.ts": 12,
  "font-width.test.ts": 12,
  "group-chapter-page.test.ts": 23,
  "history-panel.test.ts": 15,
  "live-reload.test.ts": 16,
  "note-targets-page.test.ts": 17,
  "plan-view.test.ts": 9,
  "read-view.test.ts": 25,
  "readable-text-page.test.ts": 11,
  "rerouting.test.ts": 66,
  "review-page.test.ts": 12,
  "selection-edit.test.ts": 56,
  "status.test.ts": 12,
  "structure-follow.test.ts": 24,
  "structure-page.test.ts": 15,
  "structures.test.ts": 19,
  "text-page.test.ts": 19,
  "view-tools-page.test.ts": 60,
  "viewport.test.ts": 35,
} as const satisfies Readonly<Record<string, number>>;

export const defaultSeconds = 2.5;

const secondsByFile = new Map<string, number>(Rec.toEntries(fileSeconds));

const firstShardHeadStart = 0.05;

export const weight = (file: string): number => {
  const name = Option.getOrElse(
    Arr.last(Str.split(/[\\/]/u)(file)),
    () => file
  );

  return secondsByFile.get(name) ?? defaultSeconds;
};

interface Group {
  readonly files: ReadonlyArray<string>;
  readonly seconds: number;
}

const bySeconds = Order.mapInput(Order.Number, (group: Group) => group.seconds);

export const splitByWeight = (
  files: ReadonlyArray<string>,
  count: number
): ReadonlyArray<ReadonlyArray<string>> => {
  const total = Arr.reduce(files, 0, (sum, file) => sum + weight(file));

  const empty = Arr.makeBy(count, (index): Group => ({
    files: [],
    seconds: index === 0 ? total * firstShardHeadStart : 0,
  }));

  const heaviestFirst = Arr.sort(
    Arr.sort(files, Order.String),
    Order.flip(Order.mapInput(Order.Number, weight))
  );

  const groups = Arr.reduce(heaviestFirst, empty, (all, file) => {
    const [lightest] = Arr.sort(all, bySeconds);

    return Arr.map(all, (group) =>
      group === lightest
        ? {
            files: [...group.files, file],
            seconds: group.seconds + weight(file),
          }
        : group
    );
  });

  return Arr.map(groups, (group) => group.files);
};

export default class WeightedShardSequencer extends BaseSequencer {
  public override shard(
    files: Array<TestSpecification>
  ): Promise<Array<TestSpecification>> {
    const { count, index } = this.ctx.config.shard ?? { count: 1, index: 1 };

    const groups = splitByWeight(
      Arr.map(files, (spec) => spec.moduleId),
      count
    );

    const mine = new Set(groups[index - 1]);

    return Promise.resolve(
      Arr.filter(files, (spec) => mine.has(spec.moduleId))
    );
  }
}
