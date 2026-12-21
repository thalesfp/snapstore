// One store, one key, at most two GETs. Transport replies may arrive even
// after the caller resets the key or destroys the store.
let issued = 0;
let owner = 0;
let firstDone = false;
let secondDone = false;
let destroyed = false;

// Observable through the store interface in tests/verification.test.ts.
export let visible = 0;
export let status = "idle";

// History for the checks, independent of the token used to publish a reply.
let resetThrough = 0;
let stalePublication = false;
let publications = 0;
let publicationsAtDestroy = 0;

export function start() {
  if (destroyed || issued === 2) return;
  issued += 1;
  owner = issued;
  status = "loading";
}

export function finish(id: 1 | 2, success: boolean) {
  if (id > issued || (id === 1 ? firstDone : secondDone)) return;
  if (id === 1) firstDone = true;
  else secondDone = true;

  if (id !== owner) return;
  owner = 0;
  status = success ? "ready" : "error";
  if (success) visible = id;
  publications += 1;
  stalePublication = id !== issued || id <= resetThrough;
}

export function reset() {
  if (destroyed) return;
  owner = 0;
  status = "idle";
  resetThrough = issued;
}

export function destroy() {
  destroyed = true;
  status = "idle";
  owner = 0;
  publicationsAtDestroy = publications;
}

export const onlyCurrentReplyPublishes = () => !stalePublication;
export const noPublicationAfterDestroy = () => !destroyed || publications === publicationsAtDestroy;
export const pendingHasOwner = () => (status === "loading") === (owner !== 0);
export const readyShowsLatest = () => status !== "ready" || visible === issued;
