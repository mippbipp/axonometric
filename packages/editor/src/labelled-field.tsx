import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@axonometric/ui/components/field";
import { cn } from "@axonometric/ui/lib/utils";
import type { ReactNode } from "react";

export function LabelledField({
  children,
  className,
  description,
  disabled,
  failure,
  failureProps,
  hideLabel = false,
  label,
  labelClassName,
}: {
  readonly children: ReactNode;
  readonly className?: string;
  readonly description?: string;
  readonly disabled?: boolean;
  readonly failure?: string;
  readonly failureProps?: Readonly<Record<`data-${string}`, string>>;
  readonly hideLabel?: boolean;
  readonly label: ReactNode;
  readonly labelClassName?: string;
}) {
  return (
    <Field
      className={cn("flex flex-col gap-1", className)}
      disabled={disabled}
      invalid={failure === undefined ? undefined : true}
    >
      <FieldLabel
        className={cn(hideLabel ? "sr-only" : "opacity-70", labelClassName)}
      >
        {label}
      </FieldLabel>
      {children}
      {description === undefined ? null : (
        <FieldDescription className="text-xs opacity-70">
          {description}
        </FieldDescription>
      )}
      {failure === undefined ? null : (
        <FieldError
          className="border-refused border-l-2 pl-2 text-xs"
          match
          {...failureProps}
        >
          {failure}
        </FieldError>
      )}
    </Field>
  );
}
