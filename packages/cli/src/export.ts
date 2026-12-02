import {
  chapterStopsOf,
  defaultFlowChoice,
  excalidrawOf,
  excalidrawText,
  exportName,
  placeStructures,
  pngScale,
  svgRequestOf,
  views,
  whiteBackground,
} from "@axonometric/contracts";
import type {
  ChapterStop,
  FlowChoice,
  MapState,
  View,
} from "@axonometric/contracts";
import { svgFileOf } from "@axonometric/drawing";
import {
  Array as Arr,
  Console,
  Effect,
  FileSystem,
  Option,
  Path,
  Schema,
} from "effect";
import { Argument, CliError, Command, Flag } from "effect/cli";

import { printNotes } from "./build.ts";
import { homePaths } from "./home-paths.ts";
import { withLock } from "./lock.ts";
import { loadMap } from "./map-files.ts";
import { rasterise } from "./rasterise.ts";
import type { RasteriseFailed } from "./rasterise.ts";
import { writeAll } from "./write-files.ts";

export const formats = ["svg", "png", "excalidraw"] as const;

export type Format = (typeof formats)[number];

export const backgrounds = ["paper", "white"] as const;

export type Background = (typeof backgrounds)[number];

export class ExportRejected extends Schema.TaggedError<
  ExportRejected,
  { readonly brand: unique symbol }
>()("ExportRejected", { reason: Schema.String }) {
  public override get [CliError.userMessage]() {
    return `${this.reason} export wrote nothing.`;
  }
}

const chapterIndexOf = (
  stops: ReadonlyArray<ChapterStop>,
  input: string
): Option.Option<number> => {
  const byId = Arr.findFirstIndex(stops, (stop) => stop.id === input);

  if (Option.isSome(byId)) {
    return byId;
  }

  const number = /^\d+$/u.test(input) ? Number(input) : 0;

  return number >= 1 && number <= stops.length
    ? Option.some(number - 1)
    : Option.none();
};

const unknownChapter = (stops: ReadonlyArray<ChapterStop>, input: string) => {
  const listed = Arr.join(
    Arr.map(stops, (stop, at) => `${at + 1} (${stop.id})`),
    ", "
  );

  return `Unknown chapter "${input}". Use a number from 1 to ${stops.length}, or an id. The chapters are: ${listed}.`;
};

const flowChoiceOf = ({
  chapters,
  index,
  input,
  state,
  stop,
}: {
  readonly chapters: number;
  readonly index: number;
  readonly input: Option.Option<string>;
  readonly state: MapState;
  readonly stop: ChapterStop | undefined;
}): Effect.Effect<FlowChoice, ExportRejected> => {
  if (stop === undefined) {
    return Effect.succeed({ kind: "chapter" });
  }

  const isLast = index === chapters - 1;

  if (Option.isNone(input)) {
    return Effect.succeed(
      defaultFlowChoice({ data: state.data, isLast, stop })
    );
  }

  const { flows } = state.data;
  const named = input.value;

  if (!isLast) {
    return Effect.fail(
      ExportRejected.make({
        reason: `--flow picks a flow to play in the last chapter, and chapter "${stop.id}" isn't the last. Leave --flow out, or use --chapter ${chapters}.`,
      })
    );
  }

  if (named === "all") {
    return Effect.succeed({ kind: "all" });
  }

  if (Arr.some(flows, (flow) => flow.id === named)) {
    return Effect.succeed({ id: named, kind: "flow" });
  }

  const ids = Arr.join(
    Arr.map(flows, (flow) => flow.id),
    ", "
  );

  return Effect.fail(
    ExportRejected.make({
      reason: `Unknown flow "${named}". Use all${ids === "" ? "" : ` or one of the map's flows: ${ids}`}.`,
    })
  );
};

export interface ExportRequest {
  readonly background: Background;
  readonly chapter: Option.Option<string>;
  readonly flow: Option.Option<string>;
  readonly format: Format;
  readonly home: string;
  readonly output: Option.Option<string>;
  readonly proposed: boolean;
  readonly view: View;
}

const extensions = {
  excalidraw: "excalidraw",
  png: "png",
  svg: "svg",
} as const satisfies Record<Format, string>;

export const defaultExportFile = ({
  chapter,
  format,
  output,
  state,
  view,
}: {
  readonly chapter: number;
  readonly format: Format;
  readonly output: string;
  readonly state: MapState;
  readonly view: View;
}) =>
  Path.Path.use((path) =>
    Effect.succeed(
      path.join(
        output,
        `${format === "excalidraw" ? state.system : exportName({ chapter, system: state.system, view })}.${extensions[format]}`
      )
    )
  );

export interface Drawing {
  readonly background: Background;
  readonly chapter: number;
  readonly choice: FlowChoice;
  readonly state: MapState;
  readonly view: View;
}

export const svgRequestOfExport = (drawing: Drawing) =>
  svgRequestOf({
    background: drawing.background,
    chapter: drawing.chapter,
    choice: drawing.choice,
    hovered: null,
    pinned: null,
    state: drawing.state,
    theme: "light",
    view: drawing.view,
  });

const contentOf = Effect.fnUntraced(function* (
  format: Format,
  drawing: Drawing
): Effect.fn.Return<
  string | Uint8Array,
  RasteriseFailed,
  FileSystem.FileSystem | Path.Path
> {
  if (format === "excalidraw") {
    return excalidrawText(
      excalidrawOf({
        background:
          drawing.background === "white" ? whiteBackground : undefined,
        data: drawing.state.data,
        layout: drawing.state.layout,
      })
    );
  }

  const { text } = svgFileOf(svgRequestOfExport(drawing));

  return format === "svg" ? text : yield* rasterise(text, pngScale);
});

const exportMap = Effect.fn("export")(function* (request: ExportRequest) {
  const path = yield* Path.Path;
  const fs = yield* FileSystem.FileSystem;
  const { background, format, view } = request;
  const paths = yield* homePaths(request.home);
  const { output } = paths;

  const lock = yield* withLock(paths, "export");

  const { data, layout, sourceLinks, sourcesSkipped, warnings } =
    yield* loadMap({
      arrange: (mapData, saved) => placeStructures(mapData, saved).layout,
      command: "export",
      paths,
      proposed: request.proposed,
    });

  const state: MapState = {
    data,
    layout,
    sourceLinks,
    system: paths.system,
  };
  const stops = chapterStopsOf(state);

  const index = yield* Option.match(request.chapter, {
    onNone: () => Effect.succeed(stops.length - 1),
    onSome: (input) =>
      Effect.fromOption(chapterIndexOf(stops, input)).pipe(
        Effect.mapError(() =>
          ExportRejected.make({ reason: unknownChapter(stops, input) })
        )
      ),
  });

  const stop = stops[index];

  const choice = yield* flowChoiceOf({
    chapters: stops.length,
    index,
    input: request.flow,
    state,
    stop,
  });

  yield* printNotes({ sourcesSkipped, warnings });

  const target = Option.isSome(request.output)
    ? request.output.value
    : yield* defaultExportFile({
        chapter: index + 1,
        format,
        output,
        state,
        view,
      });

  const content = yield* contentOf(format, {
    background,
    chapter: index,
    choice,
    state,
    view,
  });

  yield* fs.makeDirectory(path.dirname(target), { recursive: true });

  yield* writeAll(lock, [{ content, file: target }]);

  return yield* Console.log(`Wrote ${target}.`);
}, Effect.scoped);

const choice = <const Values extends ReadonlyArray<string>>(
  name: string,
  values: Values
) => Flag.Literals(name, values);

/* oxlint-disable perfectionist/sort-objects -- these keys set the flag order `--help` prints, so they stay in the written order */
export const exportCommand = Command.make(
  "export",
  {
    home: Argument.Directory("home", { mustExist: true }).pipe(
      Argument.withDescription(
        "The map's home folder, holding data.mjs and layout.json"
      )
    ),
    format: choice("format", formats).pipe(
      Flag.withDefault("svg"),
      Flag.withDescription(
        "The file to write: an SVG or PNG of one view and chapter, like the page's Export menu, or an Excalidraw file of the whole map at Plan view's positions"
      )
    ),
    view: choice("view", views).pipe(
      Flag.withDefault("iso"),
      Flag.withDescription("The view to draw. Excalidraw files ignore it.")
    ),
    chapter: Flag.String("chapter").pipe(
      Flag.optional,
      Flag.withDescription(
        "The chapter to draw, by its number from 1 or its id. Without it, the last chapter, which shows the whole map. Excalidraw files ignore it."
      )
    ),
    flow: Flag.String("flow").pipe(
      Flag.optional,
      Flag.withDescription(
        "In the last chapter, the flow to play: a flow's id, or all. The spotlight holds that flow's hops and fades the rest; all fades nothing. Without it, the chapter's own hops."
      )
    ),
    background: choice("background", backgrounds).pipe(
      Flag.withDefault("paper"),
      Flag.withDescription("The background colour")
    ),
    proposed: Flag.Boolean("proposed").pipe(
      Flag.withDefault(false),
      Flag.withDescription(
        "Draw the map with every open layout change applied, the engineer's and the agent's, before they are accepted. Without it, the accepted layout"
      )
    ),
    output: Flag.String("output").pipe(
      Flag.optional,
      Flag.withAlias("o"),
      Flag.withDescription(
        "The file to write. Without it, the page's file name, next to SYSTEM.md. Missing folders are created."
      )
    ),
  },
  /* oxlint-enable perfectionist/sort-objects */
  (request) => exportMap(request)
).pipe(
  Command.withDescription(
    "Write the map as an SVG, a PNG or an Excalidraw file, like the page's Export menu. Validates the map first, and writes nothing if it has an error. With --proposed, draws the map with its open layout changes applied."
  ),
  Command.withExamples([
    {
      command: "axonometric export docs/pipeline/map --format excalidraw",
      description: "Write pipeline.excalidraw next to SYSTEM.md",
    },
    {
      command: "axonometric export docs/pipeline/map --flow f-repair",
      description:
        "Draw the last chapter with one flow's hops in the spotlight",
    },
    {
      command:
        "axonometric export docs/pipeline/map --format png --view plan --chapter 3 --background white",
      description: "Draw chapter 3 in Plan view on white as a PNG",
    },
  ])
);
