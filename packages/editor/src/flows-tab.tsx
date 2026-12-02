import {
  hopLabelOf,
  marked,
  removedHopMark,
  maxFlowNameLength,
  newFlowId,
} from "@axonometric/contracts";
import type { Flow } from "@axonometric/contracts";
import { Button } from "@axonometric/ui/components/button";
import { Checkbox, CheckboxGroup } from "@axonometric/ui/components/checkbox";
import { FieldLegend, FieldSet } from "@axonometric/ui/components/field";
import { Input } from "@axonometric/ui/components/input";
import { Array as Arr, Option, Result } from "effect";
import { useState } from "react";

import { useConnections } from "./connections-context.ts";
import { uiControlClass } from "./control-class.ts";
import { LabelledField } from "./labelled-field.tsx";
import { SortableGrip, SortableList, SortableRow } from "./sortable-list.tsx";
import { useWalkthrough } from "./walkthrough-context.ts";

const failureOf = <A,>(outcome: Result.Result<A, string>) =>
  Option.getOrUndefined(Result.getFailure(outcome));

function SortRowContent({
  id,
  name,
  note,
  prefix,
}: {
  readonly id: string;
  readonly name: string;
  readonly note?: string | undefined;
  readonly prefix?: string;
}) {
  return (
    <>
      <SortableGrip
        name={note === undefined ? name : `${name}, ${note}`}
        value={id}
      />
      <span className="min-w-0 flex-1 break-words" data-sort-content={id}>
        {prefix === undefined ? null : (
          <span className="text-dim-ink">{prefix}</span>
        )}
        {name}
        {note === undefined ? null : (
          <span className="text-dim-ink" data-sort-note={id}>
            {` · ${note}`}
          </span>
        )}
      </span>
    </>
  );
}

function FlowEditor({ flow }: { readonly flow: Flow }) {
  const connections = useConnections();
  const { state } = useWalkthrough();
  const [name, setName] = useState<string | undefined>();
  const [refused, setRefused] = useState<
    { readonly on: "name" | "hops"; readonly why: string } | undefined
  >();

  if (connections === null) {
    return null;
  }

  const { canPropose } = connections;
  const { hops } = connections.proposed.state.data;
  const labelOf = hopLabelOf(hops);
  const removed = marked(connections.proposed, removedHopMark);

  const noteOf = (hop: string) =>
    removed.has(hop) ? "proposed for deletion" : undefined;

  const proposedHere = !Arr.some(
    state.data.flows,
    (held) => held.id === flow.id
  );

  const send = (change: Parameters<typeof connections.proposeFlow>[0]) => {
    const on = change.action === "rename" ? "name" : "hops";
    const refusal = connections.refusalOfFlow(change);

    if (refusal !== undefined) {
      setRefused({ on, why: refusal });

      return;
    }

    setRefused(undefined);
    connections.proposeFlow(change, (outcome) => {
      const why = failureOf(outcome);

      setRefused(why === undefined ? undefined : { on, why });
    });
  };

  return (
    <li
      className="border-ink/40 flex flex-col gap-2 border p-2"
      data-flow-editor={flow.id}
    >
      <div className="flex items-end gap-1.5">
        <LabelledField
          className="min-w-0 flex-1 text-xs"
          disabled={!canPropose}
          failure={refused?.on === "name" ? refused.why : undefined}
          failureProps={{ "data-flow-failure": "" }}
          label={`Name${proposedHere ? " (proposed)" : ""}`}
        >
          <Input
            autoComplete="off"
            data-flow-name={flow.id}
            maxLength={maxFlowNameLength}
            onValueChange={(next) => {
              setRefused(undefined);
              setName(next);
            }}
            value={name ?? flow.name}
          />
        </LabelledField>
        {name !== undefined &&
        name.trim() !== "" &&
        name.trim() !== flow.name ? (
          <Button
            className={uiControlClass}
            data-flow-rename={flow.id}
            disabled={!canPropose}
            onClick={() => {
              send({ action: "rename", flow: flow.id, name: name.trim() });
              setName(undefined);
            }}
          >
            Rename
          </Button>
        ) : null}
      </div>
      <SortableList
        dataList={`hops:${flow.id}`}
        disabled={!canPropose}
        label={`Hops of ${flow.name}`}
        onMove={(order) => {
          if (Arr.isReadonlyArrayNonEmpty(order)) {
            send({ action: "hops", flow: flow.id, hops: order });
          }
        }}
        order={flow.hops}
        spoken={(hop) => {
          const note = noteOf(hop);

          return note === undefined ? labelOf(hop) : `${labelOf(hop)}, ${note}`;
        }}
      >
        {(live) =>
          Arr.map(live, (hop) => {
            const note = noteOf(hop);

            return (
              <SortableRow
                data-sort-marked={note !== undefined}
                key={hop}
                value={hop}
              >
                <SortRowContent
                  id={hop}
                  name={labelOf(hop)}
                  note={note}
                  prefix={`${flow.hops.indexOf(hop) + 1}. `}
                />
              </SortableRow>
            );
          })
        }
      </SortableList>
      {refused?.on === "hops" ? (
        <p className="border-refused border-l-2 pl-2 text-xs" data-flow-failure>
          {refused.why}
        </p>
      ) : null}
    </li>
  );
}

function NewFlowForm() {
  const connections = useConnections();
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<ReadonlyArray<string>>([]);
  const [failure, setFailure] = useState<string | undefined>();

  if (connections === null) {
    return null;
  }

  const removed = marked(connections.proposed, removedHopMark);

  const hops = Arr.filter(
    connections.proposed.state.data.hops,
    ({ id: hop }) => !removed.has(hop)
  );

  const listed = Arr.filter(picked, (hop) => !removed.has(hop));

  return (
    <form
      aria-label="Create a flow"
      className="flex flex-col gap-2 text-xs"
      data-new-flow
      onSubmit={(event) => {
        event.preventDefault();

        const made = name.trim();

        if (made === "" || !Arr.isReadonlyArrayNonEmpty(listed)) {
          return;
        }

        const change = {
          action: "add" as const,
          flow: { id: newFlowId(made), name: made },
          hops: listed,
        };

        const refusal = connections.refusalOfFlow(change);

        if (refusal !== undefined) {
          setFailure(refusal);

          return;
        }

        connections.proposeFlow(change, (outcome) => {
          const why = failureOf(outcome);

          setFailure(why);

          if (why === undefined) {
            setName("");
            setPicked([]);
          }
        });
      }}
    >
      <LabelledField
        disabled={!connections.canPropose}
        failure={failure}
        failureProps={{ "data-new-flow-failure": "" }}
        label="New flow"
      >
        <Input
          autoComplete="off"
          data-new-flow-name
          maxLength={maxFlowNameLength}
          onValueChange={(next) => {
            setFailure(undefined);
            setName(next);
          }}
          value={name}
        />
      </LabelledField>
      <FieldSet className="flex flex-col gap-1">
        <FieldLegend className="opacity-70">Starts with these hops</FieldLegend>
        <CheckboxGroup
          className="max-h-32 overflow-y-auto"
          disabled={!connections.canPropose}
          onValueChange={(next) => {
            // The group lists values in screen order. A flow starts in the order hops were ticked.
            setPicked([
              ...Arr.filter(picked, (hop) => next.includes(hop)),
              ...Arr.filter(next, (hop) => !picked.includes(hop)),
            ]);
          }}
          render={<ul />}
          value={[...picked]}
        >
          {Arr.map(hops, ({ id: hop, label }) => (
            <li key={hop}>
              <label className="flex items-center gap-2">
                <Checkbox data-new-flow-hop={hop} value={hop} />
                <span className="min-w-0 break-words">{label}</span>
              </label>
            </li>
          ))}
        </CheckboxGroup>
      </FieldSet>
      <Button
        className={`${uiControlClass} self-start`}
        data-new-flow-submit
        disabled={
          !connections.canPropose || name.trim() === "" || listed.length === 0
        }
        type="submit"
      >
        Create flow
      </Button>
    </form>
  );
}

export function FlowsTab() {
  const connections = useConnections();
  const [failure, setFailure] = useState<string | undefined>();

  if (connections === null) {
    return null;
  }

  const { flows } = connections.proposed.state.data;
  const flowNames = new Map(Arr.map(flows, ({ id, name }) => [id, name]));

  return (
    <section className="flex flex-col gap-3" data-flows-tab>
      <p className="text-xs opacity-70">
        A flow is a named, ordered list of hops. Rename a flow, drag its hops
        into a new order, or reorder the flows. Each change is a proposal for
        the agent.
      </p>
      {flows.length > 1 ? (
        <section className="flex flex-col gap-1">
          <h3 className="text-xs tracking-widest uppercase opacity-70">
            Order of the flows
          </h3>
          <SortableList
            dataList="flows"
            disabled={!connections.canPropose}
            label="Order of the flows"
            onMove={(order) => {
              if (!Arr.isReadonlyArrayNonEmpty(order)) {
                return;
              }

              const change = { action: "reorder" as const, flows: order };
              const refusal = connections.refusalOfFlow(change);

              if (refusal !== undefined) {
                setFailure(refusal);

                return;
              }

              setFailure(undefined);
              connections.proposeFlow(change, (outcome) => {
                setFailure(failureOf(outcome));
              });
            }}
            order={Arr.map(flows, ({ id }) => id)}
            spoken={(id) => flowNames.get(id)}
          >
            {(live) =>
              Arr.map(live, (id) => (
                <SortableRow data-sort-marked={false} key={id} value={id}>
                  <SortRowContent id={id} name={flowNames.get(id) ?? id} />
                </SortableRow>
              ))
            }
          </SortableList>
          {failure === undefined ? null : (
            <p
              className="border-refused border-l-2 pl-2 text-xs"
              data-flows-failure
            >
              {failure}
            </p>
          )}
        </section>
      ) : null}
      <ul className="flex flex-col gap-2">
        {Arr.map(flows, (flow) => (
          <FlowEditor flow={flow} key={flow.id} />
        ))}
      </ul>
      <NewFlowForm />
    </section>
  );
}
