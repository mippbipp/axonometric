/** The release this tab last reloaded for, so a page that still differs after the reload stays put. */
const reloadedForKey = "axonometric-reloaded-for";

/**
 * Reloads the page to run the server's page for `release`, unless this tab
 * already reloaded for it, and says whether it reloads. A tab whose storage
 * is blocked can't tell, so it doesn't reload.
 */
export const reloadFor = (release: string): boolean => {
  try {
    if (sessionStorage.getItem(reloadedForKey) === release) {
      return false;
    }

    sessionStorage.setItem(reloadedForKey, release);
  } catch {
    return false;
  }

  location.reload();

  return true;
};

/** Forgets the last reload, once the page and its server agree. */
export const settledRelease = () => {
  try {
    sessionStorage.removeItem(reloadedForKey);
  } catch {
    // Without storage there is nothing to forget.
  }
};
