import {
  SortableList as UiSortableList,
  SortableListHandle,
  SortableListItem,
} from "@axonometric/ui/components/sortable-list";
import { cn } from "@axonometric/ui/lib/utils";
import type { ComponentProps, ReactNode } from "react";

export function SortableList({
  children,
  dataList,
  disabled,
  label,
  onMove,
  order,
  spoken,
  ...rest
}: Omit<
  ComponentProps<typeof UiSortableList>,
  | "aria-label"
  | "children"
  | "className"
  | "disabled"
  | "label"
  | "onValueChange"
  | "value"
> & {
  readonly children: (order: ReadonlyArray<string>) => ReactNode;
  readonly dataList: string;
  readonly disabled: boolean;
  readonly label: string;
  readonly onMove: (order: ReadonlyArray<string>) => void;
  readonly order: ReadonlyArray<string>;
  readonly spoken: (id: string) => string | undefined;
}) {
  return (
    <UiSortableList
      {...rest}
      aria-label={label}
      className="gap-1"
      data-sortable={dataList}
      disabled={disabled}
      label={spoken}
      onValueChange={(next) => {
        onMove(next);
      }}
      value={[...order]}
    >
      {({ order: live }) => children(live)}
    </UiSortableList>
  );
}

export function SortableRow({
  children,
  className,
  value,
  ...rest
}: Omit<ComponentProps<typeof SortableListItem>, "className" | "value"> & {
  readonly className?: string;
  readonly value: string;
}) {
  return (
    <SortableListItem
      {...rest}
      className={cn(
        "border-ink/50 data-[grabbed]:border-ink data-[sort-marked=true]:border-refused data-[grabbed]:outline-ink flex items-center gap-1.5 border px-1.5 py-1 text-sm data-[dragging]:opacity-80 data-[grabbed]:outline-2 data-[sort-marked=true]:border-dashed",
        className
      )}
      data-sort-row={value}
      value={value}
    >
      {children}
    </SortableListItem>
  );
}

export function SortableGrip({
  name,
  value,
}: {
  readonly name: string;
  readonly value: string;
}) {
  return (
    <SortableListHandle
      aria-label={`Reorder ${name}. Press Space to pick up, arrow keys to move, Space to drop.`}
      className="px-1"
      data-sort-grip={value}
      value={value}
    >
      ⠿
    </SortableListHandle>
  );
}
