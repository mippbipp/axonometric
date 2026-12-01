import { Array as Arr, Option, Result } from "effect";

import type { ChangeId, Proposals } from "./proposals.ts";
import { frozenRefusal, reviewEntries } from "./review.ts";

export interface ProposalKind<C> {
  readonly edited: (
    open: ReadonlyArray<{ readonly change: C; readonly id: ChangeId }>,
    change: C
  ) => Option.Option<
    ReadonlyArray<{ readonly change: C; readonly id: ChangeId }>
  >;
  readonly isAdd: (change: C) => boolean;
  readonly isCurrent: (change: C) => boolean;
  readonly noun: string;
  readonly open: (
    proposals: Proposals
  ) => ReadonlyArray<{ readonly change: C; readonly id: ChangeId }>;
  readonly refusal: (change: C) => Option.Option<string>;
  readonly sameChange: (a: C, b: C) => boolean;
  readonly sameSubject: (a: C, b: C) => boolean;
  readonly targetOf: (change: C) => string;
  readonly waitingAdds: (proposals: Proposals) => ReadonlyArray<string>;
  readonly withOpen: (
    proposals: Proposals,
    open: ReadonlyArray<{ readonly change: C; readonly id: ChangeId }>
  ) => Proposals;
}

export const idRefusal = <C>({
  change,
  id,
  kind,
  proposals,
}: {
  readonly change: C;
  readonly id: ChangeId;
  readonly kind: ProposalKind<C>;
  readonly proposals: Proposals;
}): Option.Option<string> => {
  const taken = `The id "${id}" is already in use.`;

  const own = Arr.findFirst(kind.open(proposals), (held) => held.id === id);

  if (Option.isSome(own)) {
    return kind.sameSubject(own.value.change, change)
      ? Option.none()
      : Option.some(taken);
  }

  return Option.orElse(frozenRefusal(proposals, id), () =>
    Arr.some(reviewEntries(proposals), ({ item }) => item.id === id)
      ? Option.some(taken)
      : Option.none()
  );
};

const targetRefusal = <C>({
  change,
  id,
  kind,
  proposals,
}: {
  readonly change: C;
  readonly id: ChangeId;
  readonly kind: ProposalKind<C>;
  readonly proposals: Proposals;
}): Option.Option<string> => {
  const target = kind.targetOf(change);

  const addedTwice =
    kind.isAdd(change) &&
    Arr.some(
      kind.open(proposals),
      (other) =>
        other.id !== id &&
        kind.isAdd(other.change) &&
        kind.targetOf(other.change) === target
    );

  if (addedTwice) {
    return Option.some(
      `Another proposal already adds a ${kind.noun} with the id "${target}".`
    );
  }

  return Arr.some(kind.waitingAdds(proposals), (other) => other === target)
    ? Option.some(
        `"${target}" is a new ${kind.noun} in a batch that is waiting for the agent. Edits go in the next batch, once the agent commits.`
      )
    : Option.none();
};

export const proposeInto = <C>({
  change,
  id,
  kind,
  proposals,
}: {
  readonly change: C;
  readonly id: ChangeId;
  readonly kind: ProposalKind<C>;
  readonly proposals: Proposals;
}): Result.Result<Proposals, string> => {
  const open = kind.open(proposals);

  const refused = Option.orElse(
    idRefusal({ change, id, kind, proposals }),
    () => targetRefusal({ change, id, kind, proposals })
  );

  const sent = Arr.findFirst(open, (held) => held.id === id);

  if (
    Option.exists(sent, (held) => kind.sameChange(held.change, change)) &&
    Option.isNone(frozenRefusal(proposals, id))
  ) {
    return Result.succeed(proposals);
  }

  if (Option.isSome(refused)) {
    return Result.fail(refused.value);
  }

  const folded = kind.isAdd(change) ? Option.none() : kind.edited(open, change);

  if (Option.isSome(folded)) {
    return Result.succeed(kind.withOpen(proposals, folded.value));
  }

  const unfit = kind.refusal(change);

  if (Option.isSome(unfit)) {
    return Result.fail(unfit.value);
  }

  const twin = Arr.findFirst(
    open,
    (held) => !kind.isAdd(held.change) && kind.sameSubject(held.change, change)
  );

  const keptId = Option.match(twin, {
    onNone: () => id,
    onSome: (held) => held.id,
  });

  if (!kind.isAdd(change) && kind.isCurrent(change)) {
    return Result.succeed(
      Option.isNone(twin)
        ? proposals
        : kind.withOpen(
            proposals,
            Arr.filter(open, (held) => held.id !== keptId)
          )
    );
  }

  const existing = Arr.findFirst(open, (held) => held.id === keptId);

  if (Option.exists(existing, (held) => kind.sameChange(held.change, change))) {
    return Result.succeed(proposals);
  }

  return Result.succeed(
    kind.withOpen(
      proposals,
      Option.isSome(existing)
        ? Arr.map(open, (held) =>
            held.id === keptId ? { change, id: keptId } : held
          )
        : [...open, { change, id: keptId }]
    )
  );
};
