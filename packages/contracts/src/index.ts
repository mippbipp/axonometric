export { describeCause } from "./cause.ts";

export { acceptanceMessage, acceptLayoutChanges } from "./accept.ts";

export type { Acceptance, DroppedChange, MessageOptions } from "./accept.ts";

export { chapterStopsOf, wholeMapChapterId } from "./chapters.ts";

export type { ChapterStop } from "./chapters.ts";

export { checkMap, linkTargets } from "./check.ts";

export type { CheckOptions, MapFiles } from "./check.ts";

export { excalidrawIds, excalidrawOf, excalidrawText } from "./excalidraw.ts";

export type {
  ExcalidrawArrow,
  ExcalidrawBinding,
  ExcalidrawBound,
  ExcalidrawElement,
  ExcalidrawFile,
  ExcalidrawFrame,
  ExcalidrawRectangle,
  ExcalidrawSource,
  ExcalidrawText,
} from "./excalidraw.ts";

export { editStorage } from "./edit-storage.ts";

export { exportName, pngScale } from "./export-name.ts";

export { groundOutline, toPoints } from "./ground-outline.ts";

export {
  dashes,
  exportFontFamily,
  fadedOpacity,
  exportFontStack,
  palette,
  whiteBackground,
} from "./palette.ts";

export { fileVersionFields, formatVersion } from "./fields.ts";

export {
  AcceptedItem,
  historyFolder,
  parseRevisionFileName,
  RejectedItem,
  Revision,
  RevisionFile,
  revisionFileName,
} from "./revisions.ts";

export {
  boxOutline,
  corners,
  gridOnScreen,
  nameTagRect,
  nameTagText,
  project,
  tagCharWidth,
  tagCoversBox,
  tagDrop,
  tagHeight,
  tagOffset,
  tagPadding,
  tileHeight,
  tileWidth,
} from "./iso.ts";

export type { Corners, GridPosition, ScreenPoint, ScreenRect } from "./iso.ts";

export {
  changedProblems,
  chapterViews,
  drawingProblems,
  finished,
  footprintsOverlap,
  offEndFindings,
  onOutline,
  placedStructures,
  spanOf,
} from "./layout-checks.ts";

export { dragCheckOf, dragCheckOffGlobal } from "./drag-check.ts";

export type { DragAnswer, DragCheck, DragStep } from "./drag-check.ts";

export type {
  ChapterView,
  Checkable,
  CheckScope,
  DraggedProblem,
  HopEnds,
  OffEnd,
  PlacedStructure,
  Turns,
} from "./layout-checks.ts";

export { isoHeights } from "./iso-heights.ts";

export { groundProjections, planTagSpots, projectPlan, views } from "./plan.ts";

export type { GroundProjection, View } from "./plan.ts";

export {
  GridPoint,
  Layout,
  LayoutFile,
  maxRoutePoints,
  maxRouteReach,
  Placement,
  RouteOverride,
  samePlacement,
  samePosition,
  sameSize,
} from "./layout.ts";

export {
  defaultFootprint,
  groupGap,
  placeStructures,
  structureGap,
} from "./placement.ts";

export type { PlacedLayout } from "./placement.ts";

export {
  boundsOfPoints,
  gapBetween,
  growRect,
  rectPolygon,
  segmentsOf,
} from "./geometry.ts";

export type { Segment } from "./geometry.ts";

export { arrowHalfWidth } from "./ends.ts";

export { drawnRoutes } from "./fans.ts";

export { laneGap, laneRoutes, laneWidths } from "./lanes.ts";

export {
  chapterSpotlightOf,
  defaultFlowChoice,
  playedHopsOf,
  playSpotlightOf,
} from "./spotlight.ts";

export type { FlowChoice, Spotlight, SpotlightTarget } from "./spotlight.ts";

export { svgRequestOf } from "./svg-request.ts";

export type { SvgRequest } from "./svg-request.ts";

export { routeHops, routeRevealed } from "./routing.ts";

export {
  arrowheadOf,
  arrowLength,
  arrowPolygon,
  planZoneRadius,
  sceneClashes,
  placeMovingNameTags,
  placeNameTags,
  sceneOf,
  silhouette,
} from "./scene.ts";

export { detourAllowance, detourOf, isDetour } from "./detours.ts";

export {
  drawnIn,
  fitFloorOf,
  fitKeyOf,
  fitPadding,
  fittedViewOf,
  maxFitZoom,
  sceneExtentOf,
  settledScale,
  structureExtentOf,
  textZoomOf,
} from "./fitted-view.ts";

export type {
  Camera,
  CanvasSize,
  Drawn,
  FittedView,
  FittedViewSource,
} from "./fitted-view.ts";

export {
  cachedRoutesOf,
  cachedSceneOf,
  rememberScenes,
  sameContent,
  scenesDrawnBy,
  cachedTagClashesOf,
  knownSceneOf,
} from "./scene-cache.ts";
export type { DrawnScene, ScenesDrawn } from "./scene-cache.ts";

export { viewReadOf } from "./read-view.ts";

export type { ViewBox, ViewRead, ViewReadSource } from "./read-view.ts";

export { textGrowthAt, textSizes } from "./text-size.ts";

export type { TextGrowth } from "./text-size.ts";

export type {
  HiddenStretch,
  Scene,
  ClashPart,
  SceneClash,
  SceneHop,
  SceneSource,
  SceneStructure,
  SceneZone,
  TaggedBox,
} from "./scene.ts";

export type { HopRoute } from "./routing.ts";

export { groupMembers, zonesOf } from "./zones.ts";

export type { Zone, ZoneSource } from "./zones.ts";

export {
  Chapter,
  Decision,
  DeepDive,
  Flow,
  Group,
  Hop,
  hopLabelOf,
  MapData,
  OpenQuestion,
  Overview,
  Question,
  ResolvedQuestion,
  Shape,
  shapes,
  Source,
  Stat,
  Status,
  statuses,
  statusLabels,
  Step,
  Structure,
} from "./map-data.ts";

export {
  compareMarks,
  describeDifferences,
  diffMaps,
  ghostedMap,
  restoreChanges,
} from "./diff.ts";

export type {
  CompareMarks,
  DataSection,
  DifferenceLine,
  DifferenceLines,
  FieldChange,
  GhostedMap,
  HopMark,
  MapDiff,
  MapSnapshot,
  Repositioned,
  StructureMark,
} from "./diff.ts";

export { MapState, mapStateElementId } from "./map-state.ts";

export {
  dropConflicted,
  emptyHistory,
  observeFile,
  pushStep,
  redoStep,
  replayStep,
  stepOf,
  undoStep,
} from "./undo-history.ts";

export type {
  Observed,
  StepDirection,
  Stepped,
  UndoHistory,
  UndoStep,
} from "./undo-history.ts";

export {
  isQueued,
  pendingRefusal,
  pendingView,
  startPending,
  stepPending,
} from "./pending-changes.ts";

export type {
  Arrangement,
  EditNotice,
  LayoutWrite,
  PendingEdit,
  PendingInput,
  PendingOutcome,
  PendingSession,
  PendingView,
  PendingWrite,
  WriteAnswer,
} from "./pending-changes.ts";

export {
  alignMoves,
  appendMove,
  distributeMoves,
  nudgeMoves,
  structuresInBox,
} from "./arrange.ts";

export type { Alignment, Axis, GroundBox, Placements } from "./arrange.ts";

export {
  applyLayoutChanges,
  ChangeId,
  checkProposals,
  clashOf,
  discardChanges,
  emptyProposals,
  Footprint,
  hopsOf,
  HopTarget,
  LayoutChange,
  layoutAfterChanges,
  layoutChangeKey,
  LayoutChanges,
  agentChangeMade,
  agentChangeRefusal,
  layoutRefusal,
  MoveChange,
  newChangeId,
  offEndRefusal,
  placeRoute,
  placeStructure,
  Proposals,
  ProposalsFile,
  RerouteChange,
  ResizeChange,
  sameLayoutChanges,
  StructureMove,
  StructureTarget,
  structuresOf,
  Target,
  targetIdsOf,
  withCarriedRoutes,
} from "./proposals.ts";

export type { Author, Clash, Placing, PlacingRoute } from "./proposals.ts";

export {
  agentHeldWriteRefusal,
  authorChangeRefusal,
  agentTargetRefusal,
  engineerTakesOver,
  pendingRows,
  proposeAgentChange,
} from "./agent-changes.ts";

export type { AgentProposal, PendingRow } from "./agent-changes.ts";

export {
  Accepted,
  AcceptWrite,
  AgentDecision,
  HistoryEntry,
  historyEntryOf,
  HistoryList,
  LayoutChangeRefused,
  maxMessageLength,
  maxWriteBytes,
  PendingLayoutWrite,
  MapFilesUnreadable,
  RevisionNotFound,
  RevisionNumber,
  StaleProposals,
  ServedPage,
  servedPageElementId,
  ServerEvent,
  serverPaths,
  RecordedServer,
  Release,
  ServerState,
  ServerStatus,
} from "./server.ts";

export {
  normalSourcePath,
  SourceFact,
  sourceKey,
  uniqueSources,
} from "./sources.ts";

export type { SourceFacts } from "./sources.ts";

export {
  formatCount,
  formatPath,
  formatProblem,
  MapFile,
  mapError,
  MapProblem,
  mapWarning,
  problemsFromIssue,
  Severity,
  splitProblems,
} from "./problems.ts";

export {
  hopStrikeOf,
  outsideHoles,
  strikeSegments,
  structureStrikeOf,
} from "./strike.ts";

export type { HopStrike } from "./strike.ts";

export { sceneFactsOf } from "./scene-facts.ts";

export type { SceneFacts } from "./scene-facts.ts";

export {
  edgeSpotsOf,
  handleRadius,
  handleStroke,
  sides,
} from "./edge-handle-spots.ts";

export type { EdgeSpot, Side } from "./edge-handle-spots.ts";

export { hopEndAt, hopEndsOf, structureAt } from "./hop-ends.ts";

export type { HopEnd } from "./hop-ends.ts";

export {
  previewPieces,
  previewRoute,
  straightLine,
} from "./hop-preview-route.ts";

export { clearOfText, outlineClearance, textBoxesOf } from "./clear-of-text.ts";

export { dragSegment, routeVertices, segmentGuides } from "./route-drag.ts";

export type { RouteEnds, SegmentGuide } from "./route-drag.ts";

export {
  Answer,
  AnswerDate,
  Batch,
  BatchItem,
  Committed,
  maxNoteLength,
  maxSuggestionLength,
  Note,
  NoteTarget,
  NoteText,
  QuestionRef,
  RaisedQuestion,
  SpotTarget,
  Suggestion,
  SuggestionText,
  TextField,
  maxReasonLength,
  Reason,
  RequiredReason,
  StructureProposal,
  HopProposal,
  FlowProposal,
  GroupProposal,
  ChapterProposal,
  Verdict,
  verdictKinds,
} from "./proposals.ts";

export {
  acceptRefusal,
  addItem,
  batchesOf,
  breakageOf,
  checkOpenItems,
  commitBatch,
  committedRenames,
  commitMessage,
  discardProposal,
  dismissItem,
  editProposal,
  findBatchItem,
  freezeOpen,
  frozenLayoutChanges,
  frozenWriteRefusal,
  frozenRefusal,
  nextBatchNumber,
  oldestOpenBatch,
  openItemCount,
  openItems,
  recordVerdict,
  reopenItem,
  reviewEntries,
  reviewPrompt,
  changedLayoutNotice,
  engineerTextNotice,
  kindNotices,
  fullNames,
  bySection,
  inSections,
  sectionOf,
  withoutVerdict,
} from "./review.ts";

export type {
  Committing,
  FreezeResult,
  Known,
  ItemStatus,
  PartialNames,
  ReviewEntry,
} from "./review.ts";

export {
  AnswerAdd,
  FreezeWrite,
  FreezeAnswer,
  ItemWrite,
  NoteAdd,
  ItemEdit,
  ProposalRefused,
  QuestionAdd,
  ReopenWrite,
  FlowWrite,
  HopWrite,
  ChapterWrite,
  GroupWrite,
  StructureWrite,
  SuggestionAdd,
} from "./review-server.ts";

export {
  boxStroke,
  edgeStroke,
  gapAt,
  minScreenGap,
  noteMarkerRadius,
  noteMarkerStroke,
  placeNoteMarkers,
} from "./note-markers.ts";

export type {
  NoteBearers,
  NoteMarkerSpot,
  PlacedMarkers,
  PlacedSpot,
} from "./note-markers.ts";

export {
  allKinds,
  applyOrder,
  sections,
  sectionTitles,
  quoteText,
  removedMark,
  specOf,
} from "./review-kinds.ts";

export type {
  CommitContext,
  Existing,
  KindSpec,
  Landing,
  MapShape,
  Mark,
  Names,
  Pointer,
  Section,
  Touches,
  Waiting,
} from "./review-kinds.ts";

export {
  frozenItems,
  layoutUnderProposals,
  marked,
  proposedMap,
} from "./proposed-map.ts";

export type { Mappable, MarkQuery, ProposedMap } from "./proposed-map.ts";

export { proposalWorlds } from "./proposal-worlds.ts";

export type { ProposalWorlds } from "./proposal-worlds.ts";

export { namesOf } from "./review-names.ts";

export {
  proposalProblems,
  proposalProblemsTurns,
} from "./proposal-problems.ts";

export {
  FinalId,
  maxProposedReach,
  maxProposedSide,
  maxStructureNameLength,
  NewStructure,
  ProposedPlacement,
  ProvisionalId,
  sameStructureChange,
  StructureChange,
  StructureId,
  structureOf,
} from "./structure-change.ts";

export {
  actionOf,
  proposedDetails,
  proposedOneLiner,
  structureOfNew,
} from "./structure-actions.ts";

export type { DescribeNames, StructureAction } from "./structure-actions.ts";

export {
  defaultSpotFor,
  defaultSpotTurns,
  describePlacement,
  droppedIntoGroup,
  referencesTo,
  structureBreakage,
  structureChangeToData,
  structureChangeToLayout,
} from "./structure-effects.ts";

export type { DefaultSpot, StructureLanding } from "./structure-effects.ts";

export {
  addedIds,
  frozenStructureChanges,
  openStructureChanges,
} from "./structure-held.ts";

export {
  checkStructureProposals,
  newProvisionalId,
  proposeStructure,
} from "./structure-proposals.ts";

export type { StructureWorld } from "./structure-proposals.ts";

export {
  GroupChange,
  GroupId,
  groupOf,
  maxGroupTitleLength,
  NewGroup,
  provisionalGroupIdOf,
  sameGroupChange,
  sameGroupSubject,
  titleOf,
} from "./group-change.ts";

export {
  newProvisionalGroupId,
  proposeGroupWithMembers,
} from "./group-proposals.ts";

export type { GroupWorld, Member } from "./group-proposals.ts";

export { groupMark } from "./review-kinds-group.ts";

export {
  applyChapterChange,
  chapterBreakage,
  ChapterChange,
  ChapterId,
  chapterHolds,
  chapterProblems,
  chaptersAfter,
  hopsOfChange,
  HopId,
  maxPlayedHops,
  resequenced,
  revealedUpTo,
  sameChapterChange,
  structuresOfChange,
  subjectOf,
} from "./chapter-change.ts";

export type { ChapterProblem } from "./chapter-change.ts";

export { proposeChapter } from "./chapter-proposals.ts";

export type { ChapterWorld } from "./chapter-proposals.ts";

export { chapterMarkName } from "./review-kinds-chapter.ts";

export {
  fieldLabel,
  isTextField,
  parseTextField,
  plainFields,
  stepDetailField,
  stepNameField,
  textOfField,
} from "./text-fields.ts";

export type { FieldPath, StepPart } from "./text-fields.ts";

export {
  Facts,
  ReportedItem,
  ReviewedBatch,
  ReviewReport,
  VerdictFacts,
} from "./review-report.ts";

export {
  HopChange,
  HopLabel,
  HopRef,
  hopOf,
  maxHopLabelLength,
  NewHop,
  FlowRef,
  sameHopChange,
  sameHopSubject,
} from "./hop-change.ts";

export {
  FlowChange,
  FlowName,
  flowOf,
  maxFlowNameLength,
  NewFlow,
  sameFlowChange,
  sameFlowSubject,
} from "./flow-change.ts";

export {
  describeHop,
  flowsOfHop,
  hopBreakage,
  hopCandidateProblems,
  hopChangeToData,
  hopIsCurrent,
  hopLabel,
  referencesToHop,
  summarizeHop,
} from "./hop-effects.ts";

export type { HopLanding, HopNames } from "./hop-effects.ts";

export {
  describeFlow,
  flowBreakage,
  flowChangeToData,
  flowIsCurrent,
  flowLabel,
  inFlowOrder,
  summarizeFlow,
} from "./flow-effects.ts";

export type { FlowLanding, FlowNames } from "./flow-effects.ts";

export {
  addedFlowIds,
  addedHopIds,
  frozenFlowChanges,
  frozenHopChanges,
  openFlowChanges,
  openHopChanges,
} from "./connection-held.ts";

export {
  checkConnectionProposals,
  newFlowId,
  newHopId,
  proposeFlow,
  proposeHop,
} from "./connection-proposals.ts";

export type { ConnectionWorld } from "./connection-proposals.ts";

export { changedFlowMark } from "./review-kinds-flow.ts";

export { proposedHopMark, removedHopMark } from "./review-kinds-hop.ts";

export {
  entities,
  followed,
  hasRenames,
  noKnownIds,
  noRenames,
  provisionalOf,
} from "./provisional-ids.ts";

export type {
  Entity,
  KnownIds,
  Rename,
  Renames,
  VerdictContext,
} from "./provisional-ids.ts";

export { lineBreak, oneLineText } from "./text-schemas.ts";

export { hopActionOf, hopActions } from "./hop-actions.ts";

export { flowActionOf, hopsWith } from "./flow-actions.ts";
