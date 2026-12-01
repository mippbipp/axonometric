import { shapes, statuses, statusLabels } from "@axonometric/contracts";
import type {
  Shape,
  Status,
  Structure,
  StructureChange,
} from "@axonometric/contracts";
import { Array as Arr } from "effect";

export type StructureAction =
  | "delete"
  | "rename"
  | "shape"
  | "group"
  | "status";

export const changeFor = {
  delete: (structure: Structure): StructureChange => ({
    action: "delete",
    structure: structure.id,
  }),
  group: (structure: Structure, group: string): StructureChange => ({
    action: "group",
    group,
    structure: structure.id,
  }),
  rename: (structure: Structure, name: string): StructureChange => ({
    action: "rename",
    name,
    structure: structure.id,
  }),
  shape: (structure: Structure, shape: Shape): StructureChange => ({
    action: "shape",
    shape,
    structure: structure.id,
  }),
  status: (structure: Structure, status: Status): StructureChange => ({
    action: "status",
    status,
    structure: structure.id,
  }),
} as const;

export const shapeChoices: ReadonlyArray<{ label: string; value: Shape }> =
  Arr.map(shapes, (value) => ({ label: value, value }));

export const statusChoices: ReadonlyArray<{ label: string; value: Status }> =
  Arr.map(statuses, (value) => ({ label: statusLabels[value], value }));
