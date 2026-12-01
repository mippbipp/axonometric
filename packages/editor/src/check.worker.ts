import { Result, Schema } from "effect";

import { draftChecker, DraftRequest } from "./draft-check.ts";
import { CheckRequest, dragChecker } from "./drag-check.ts";
import { SceneAsk, sceneDrawer } from "./scene-draw.ts";

const decodeRequest = Schema.decodeUnknownResult(
  Schema.Union([CheckRequest, DraftRequest, SceneAsk])
);

const post = (found: unknown) => {
  postMessage(found);
};

interface Checkers {
  drafts?: ReturnType<typeof draftChecker>;
  drags?: ReturnType<typeof dragChecker>;
  scenes?: ReturnType<typeof sceneDrawer>;
}

const checkers: Checkers = {};

addEventListener("message", (event: MessageEvent<unknown>) => {
  const decoded = decodeRequest(event.data);

  if (Result.isFailure(decoded)) {
    return;
  }

  const request = decoded.success;

  if (request.kind === "scene ask") {
    checkers.scenes ??= sceneDrawer(post);
    checkers.scenes.ask(request);
  } else if (request.kind === "map" || request.kind === "step") {
    checkers.drags ??= dragChecker(post);

    if (request.kind === "map") {
      checkers.drags.map(request);
    } else {
      checkers.drags.step(request);
    }
  } else {
    checkers.drafts ??= draftChecker(post);

    if (request.kind === "draft map") {
      checkers.drafts.map(request);
      checkers.drafts.warm();
    } else if (request.kind === "draft ask") {
      checkers.drafts.ask(request);
    } else {
      checkers.drafts.stop();
    }
  }
});
