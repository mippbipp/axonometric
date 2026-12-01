import {
  SortableList as UiSortableList,
  SortableListHandle,
  SortableListItem,
} from "@axonometric/ui/components/sortable-list";
import { Array as Arr } from "effect";

export interface SortableRow {
  readonly id: string;
  readonly name: string;
  readonly note?: string | undefined;
  readonly prefix?: string;
}

const spoken = ({ name, note }: SortableRow) =>
  note === undefined ? name : `${name}, ${note}`;

export function SortableList({
  dataList,
  disabled,
  label,
  onMove,
  rows,
}: {
  readonly dataList: string;
  readonly disabled: boolean;
  readonly label: string;
  readonly onMove: (order: ReadonlyArray<string>) => void;
  readonly rows: ReadonlyArray<SortableRow>;
}) {
  const byId = new Map(Arr.map(rows, (row) => [row.id, row] as const));
  const ids = Arr.map(rows, ({ id }) => id);

  return (
    <UiSortableList
      aria-label={label}
      className="gap-1"
      data-sortable={dataList}
      disabled={disabled}
      label={(id) => {
        const row = byId.get(id);

        return row === undefined ? undefined : spoken(row);
      }}
      onValueChange={(order) => {
        onMove(order);
      }}
      value={ids}
    >
      {({ order }) =>
        Arr.flatMap(order, (id) => {
          const row = byId.get(id);

          return row === undefined ? [] : [row];
        }).map((row) => (
          <SortableListItem
            className="border-ink/50 data-[grabbed]:border-ink data-[sort-marked=true]:border-refused data-[grabbed]:outline-ink flex items-center gap-1.5 border px-1.5 py-1 text-sm data-[dragging]:opacity-80 data-[grabbed]:outline-2 data-[sort-marked=true]:border-dashed"
            data-sort-marked={row.note !== undefined}
            data-sort-row={row.id}
            key={row.id}
            value={row.id}
          >
            <SortableListHandle
              aria-label={`Reorder ${spoken(row)}. Press Space to pick up, arrow keys to move, Space to drop.`}
              className="px-1"
              data-sort-grip={row.id}
              value={row.id}
            >
              ⠿
            </SortableListHandle>
            <span
              className="min-w-0 flex-1 break-words"
              data-sort-content={row.id}
            >
              {row.prefix === undefined ? null : (
                <span className="text-dim-ink">{row.prefix}</span>
              )}
              {row.name}
              {row.note === undefined ? null : (
                <span className="text-dim-ink" data-sort-note={row.id}>
                  {` · ${row.note}`}
                </span>
              )}
            </span>
          </SortableListItem>
        ))
      }
    </UiSortableList>
  );
}
