import type { ReactNode } from "react";

export function MapLink({
  children,
  href,
}: {
  readonly children: ReactNode;
  readonly href?: string | undefined;
}) {
  if (href === undefined) {
    return <code className="wrap-anywhere">{children}</code>;
  }

  return (
    <a
      className="focus-visible:outline-ink wrap-anywhere underline underline-offset-2 hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-1"
      href={href}
      rel="noreferrer"
      target="_blank"
    >
      {children}
    </a>
  );
}
