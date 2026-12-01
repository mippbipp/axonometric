import type {
  BatchItem,
  ChapterChange,
  GroupChange,
  StructureChange,
} from "@axonometric/contracts";

const previewId = "preview";

export const structureItem = (change: StructureChange): BatchItem => ({
  change,
  id: previewId,
  kind: "structure",
});

export const groupItem = (change: GroupChange): BatchItem => ({
  change,
  id: previewId,
  kind: "group",
});

export const chapterItem = (change: ChapterChange): BatchItem => ({
  change,
  id: previewId,
  kind: "chapter",
});
