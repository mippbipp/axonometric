import { Option, Schema } from "effect";

/** Where a tab keeps the releases it has reloaded for. */
const reloadedKey = "axonometric-reloaded-for";

const ReloadedFor = Schema.fromJsonString(Schema.Array(Schema.String));

const decodeReloaded = Schema.decodeUnknownOption(ReloadedFor);

const encodeReloaded = Schema.encodeOption(ReloadedFor);

/** The tab's session storage, or nothing when the browser blocks it for the page. */
const tabStorage = (): Option.Option<Storage> =>
  Option.liftThrowable(() => sessionStorage)();

/**
 * Reloads the page to run the server's page for `release`, unless this tab
 * already reloaded for it. A tab whose storage
 * is blocked can't tell, so it doesn't reload. A server that names no
 * release counts as one release, `unnamed`.
 */
export const reloadFor = (release: Option.Option<string>): void => {
  const storage = tabStorage();
  const named = Option.getOrElse(release, () => "unnamed");

  if (Option.isNone(storage)) {
    return;
  }

  const reloaded = Option.getOrElse(
    decodeReloaded(storage.value.getItem(reloadedKey)),
    (): ReadonlyArray<string> => []
  );

  if (reloaded.includes(named)) {
    return;
  }

  const recorded = encodeReloaded([...reloaded, named]);
  const stored = Option.flatMap(recorded, (text) =>
    Option.liftThrowable(() => storage.value.setItem(reloadedKey, text))()
  );

  if (Option.isNone(stored)) {
    return;
  }

  location.reload();
};
