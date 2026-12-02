import { wholeMapChapterId } from "@axonometric/contracts";
import { Button } from "@axonometric/ui/components/button";
import { Array as Arr, Option } from "effect";
import { useState } from "react";

import { ChapterLegend } from "./chapter-legend.tsx";
import { useAcceptedPlays, useChapterMarks } from "./chapter-marks-context.ts";
import { ChoiceSelect } from "./choice-select.tsx";
import { uiControlClass } from "./control-class.ts";
import { useEditOn } from "./edit-context.ts";
import { SortableGrip, SortableList, SortableRow } from "./sortable-list.tsx";
import { useChapterPropose } from "./use-chapter-propose.ts";
import { useWalkthrough } from "./walkthrough-context.ts";

const proposedWords = {
  order: "Proposed order",
  play: "Proposed to play",
  unplay: "Proposed to stop playing",
} as const;

type Pending = keyof typeof proposedWords | undefined;

const pendingBorderClass =
  "border-ink data-[play-pending=order]:border-pending data-[play-pending=play]:border-pending data-[play-pending=unplay]:border-refused data-[play-pending=unplay]:border-dashed text-xs";

interface PlayRow {
  readonly from: string;
  readonly hop: string;
  readonly label: string;
  readonly lacks: string;
  readonly pending: Pending;
  readonly position: number;
  readonly to: string;
}

function PlayContent({ row }: { readonly row: PlayRow }) {
  const { from, label, lacks, pending, position, to } = row;

  return (
    <>
      <span className="w-4 shrink-0 opacity-70">{position}</span>
      <span className="min-w-0 flex-1 break-words">
        <b className="font-medium">{label}</b>
        <span className="opacity-70">
          {" "}
          {from} → {to}
        </span>
        {pending === undefined ? null : (
          <span className="block opacity-70" data-play-state>
            {proposedWords[pending]}
          </span>
        )}
        {lacks === "" ? null : (
          <span className="block opacity-70" data-play-lacks>
            This chapter hasn&rsquo;t revealed {lacks}.
          </span>
        )}
      </span>
    </>
  );
}

function PlayToggle({
  canPropose,
  onToggle,
  row,
}: {
  readonly canPropose: boolean;
  readonly onToggle: (hop: string, pending: Pending) => void;
  readonly row: PlayRow;
}) {
  const { hop, label, pending } = row;

  return (
    <Button
      aria-label={
        pending === "unplay"
          ? `Keep ${label} in this chapter`
          : `Remove ${label} from this chapter`
      }
      className={uiControlClass}
      data-play-toggle={hop}
      disabled={!canPropose}
      onClick={() => {
        onToggle(hop, pending);
      }}
    >
      {pending === "unplay" ? "Keep" : "Remove"}
    </Button>
  );
}

const gripName = ({ from, label, pending, to }: PlayRow) => {
  const ends = `${label}, ${from} to ${to}`;

  return pending === undefined ? ends : `${ends}, ${proposedWords[pending]}`;
};

function PlaysReadList({
  describe,
  plays,
}: {
  readonly describe: (hop: string) => PlayRow;
  readonly plays: ReadonlyArray<string>;
}) {
  return (
    <ol className="flex flex-col gap-1" data-plays>
      {Arr.map(plays, (hop) => {
        const row = describe(hop);

        return (
          <li
            className={`${pendingBorderClass} flex items-center gap-1.5 border px-1.5 py-1`}
            data-play={hop}
            data-play-pending={row.pending}
            key={hop}
          >
            <PlayContent row={row} />
          </li>
        );
      })}
    </ol>
  );
}

function PlaysSortList({
  canPropose,
  describe,
  onMove,
  onToggle,
  plays,
}: {
  readonly canPropose: boolean;
  readonly describe: (hop: string) => PlayRow;
  readonly onMove: (order: ReadonlyArray<string>) => void;
  readonly onToggle: (hop: string, pending: Pending) => void;
  readonly plays: ReadonlyArray<string>;
}) {
  return (
    <SortableList
      data-plays
      dataList="plays"
      disabled={!canPropose || plays.length < 2}
      label="Hops it plays"
      onMove={onMove}
      order={plays}
      spoken={(hop) => gripName(describe(hop))}
    >
      {(live) =>
        Arr.map(live, (hop) => {
          const row = describe(hop);

          return (
            <SortableRow
              className={pendingBorderClass}
              data-play={hop}
              data-play-pending={row.pending}
              key={hop}
              value={hop}
            >
              <SortableGrip name={gripName(row)} value={hop} />
              <PlayContent row={row} />
              <PlayToggle
                canPropose={canPropose}
                onToggle={onToggle}
                row={row}
              />
            </SortableRow>
          );
        })
      }
    </SortableList>
  );
}

function Plays(list: Parameters<typeof PlaysSortList>[0]) {
  const editOn = useEditOn();

  if (list.plays.length === 0) {
    return (
      <p className="text-xs opacity-70" data-plays-empty>
        This chapter plays no hops.
      </p>
    );
  }

  return editOn ? (
    <PlaysSortList {...list} />
  ) : (
    <PlaysReadList describe={list.describe} plays={list.plays} />
  );
}

export function ChapterEditor() {
  const { revealed, state, stop } = useWalkthrough();
  const { canPropose, failure, send, sending } = useChapterPropose();
  const editOn = useEditOn();
  const adding = useChapterMarks(stop.id, "play");
  const removing = useChapterMarks(stop.id, "unplay");
  const revealing = useChapterMarks(stop.id, "reveal");
  const hiding = useChapterMarks(stop.id, "hide");
  const acceptedPlays = useAcceptedPlays(stop.id);
  const [addHop, setAddHop] = useState("");

  const chapter = Arr.findFirst(
    state.data.chapters,
    ({ id }) => id === stop.id
  );

  if (stop.id === wholeMapChapterId || Option.isNone(chapter)) {
    return null;
  }

  const { plays } = chapter.value;
  const hops = new Map(Arr.map(state.data.hops, (hop) => [hop.id, hop]));
  const names = new Map(Arr.map(state.data.structures, (s) => [s.id, s.name]));
  const nameOf = (id: string) => names.get(id) ?? id;
  const labelOf = (id: string) => hops.get(id)?.label ?? id;

  const lacking = (hop: string) => {
    const found = hops.get(hop);
    const ends = found === undefined ? [] : [found.from, found.to];

    return Arr.filter(Arr.dedupe(ends), (end) => !revealed.has(end));
  };

  const pendingOf = (hop: string): Pending => {
    const index = plays.indexOf(hop);

    if (adding.has(hop)) {
      return "play";
    }

    if (removing.has(hop)) {
      return "unplay";
    }

    return acceptedPlays.includes(hop) && acceptedPlays[index] !== hop
      ? "order"
      : undefined;
  };

  const playable = Arr.filter(state.data.hops, ({ id }) => !plays.includes(id));

  const unrevealed = Arr.filter(
    state.data.structures,
    ({ id }) => !revealed.has(id)
  );

  const order = (next: ReadonlyArray<string>) => {
    send({ action: "order", chapter: stop.id, plays: [...next] });
  };

  const describe = (hop: string): PlayRow => {
    const found = hops.get(hop);

    return {
      from: nameOf(found?.from ?? ""),
      hop,
      label: labelOf(hop),
      lacks: Arr.join(Arr.map(lacking(hop), nameOf), " or "),
      pending: pendingOf(hop),
      position: plays.indexOf(hop) + 1,
      to: nameOf(found?.to ?? ""),
    };
  };

  return (
    <section className="flex flex-col gap-3" data-chapter-editor={stop.id}>
      <ChapterLegend />
      <div className="flex flex-col gap-1.5">
        <h3 className="text-xs tracking-widest uppercase opacity-70">
          Hops it plays
        </h3>
        <Plays
          canPropose={canPropose}
          describe={describe}
          onMove={order}
          onToggle={(hop, pending) => {
            send({
              action: pending === "unplay" ? "play" : "unplay",
              chapter: stop.id,
              hop,
            });
          }}
          plays={plays}
        />
        {!editOn || playable.length === 0 ? null : (
          <form
            className="flex gap-1.5"
            data-add-play
            onSubmit={(event) => {
              event.preventDefault();

              if (addHop !== "") {
                send({ action: "play", chapter: stop.id, hop: addHop }, () => {
                  setAddHop("");
                });
              }
            }}
          >
            <ChoiceSelect
              choices={Arr.map(playable, ({ from, id, label, to }) => ({
                label: `${label} (${nameOf(from)} → ${nameOf(to)})`,
                value: id,
              }))}
              className="min-w-0 flex-1"
              disabled={!canPropose}
              hideLabel
              label="Hop to play in this chapter"
              onChange={setAddHop}
              placeholder="Add a hop…"
              trigger={{ "data-add-play-hop": "" }}
              value={addHop}
            />
            <Button
              className={uiControlClass}
              data-add-play-submit
              disabled={!canPropose || addHop === "" || sending}
              type="submit"
            >
              Play it
            </Button>
          </form>
        )}
      </div>
      {!editOn || unrevealed.length === 0 ? null : (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-xs tracking-widest uppercase opacity-70">
            Not revealed yet
          </h3>
          <ul className="flex flex-col gap-1" data-unrevealed>
            {Arr.map(unrevealed, ({ id, name }) => (
              <li
                className="flex items-center gap-1.5 text-xs"
                data-unrevealed-structure={id}
                key={id}
              >
                <span className="min-w-0 flex-1 break-words">{name}</span>
                <Button
                  className={uiControlClass}
                  data-reveal={id}
                  disabled={!canPropose}
                  onClick={() => {
                    send({ action: "reveal", chapter: stop.id, structure: id });
                  }}
                >
                  Show in this chapter
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {revealing.size + hiding.size === 0 ? null : (
        <p className="text-xs opacity-70" data-chapter-reveal-note>
          {revealing.size > 0
            ? `Proposed to show here: ${Arr.join(Arr.map([...revealing], nameOf), ", ")}. `
            : ""}
          {hiding.size > 0
            ? `Proposed to hide from here: ${Arr.join(Arr.map([...hiding], nameOf), ", ")}.`
            : ""}
        </p>
      )}
      {failure === undefined ? null : (
        <p
          className="border-refused border-l-2 pl-2 text-xs"
          data-chapter-failure
          role="alert"
        >
          {failure}
        </p>
      )}
    </section>
  );
}
