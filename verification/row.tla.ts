// A parent may filter the last child out, or leave it mounted. A stale
// subscription can observe a missing row before React commits either change.
export let present = true;
export let mounted = true;
export let boundary = false;
export let pendingError = false;
let filter = false;
let parentNotified = false;
let reconciled = false;
let rowNotified = false;
let cleaned = false;
let destroyed = false;

export function remove(parentFilters: boolean) {
  if (!present || !mounted) return;
  present = false;
  filter = parentFilters;
}

export function notifyParent() {
  if (present || reconciled) return;
  parentNotified = true;
}

export function notifyRow() {
  if (present || !mounted || reconciled) return;
  // Snapshot errors are data until React decides to keep the child.
  rowNotified = true;
  pendingError = true;
}

export function reconcile() {
  if (reconciled || !parentNotified || !rowNotified) return;
  reconciled = true;
  mounted = !filter;
  boundary = mounted && pendingError;
  pendingError = false;
}

export function cleanup() {
  if (mounted) return;
  cleaned = true;
}

export function dispose() {
  if (mounted || !cleaned) return;
  destroyed = true;
}

export const notificationDefersError = () => pendingError === (rowNotified && !reconciled);
export const removedChildDoesNotThrow = () => !boundary || (reconciled && mounted);
export const liveErrorReachesBoundary = () => !reconciled || !mounted || boundary;
export const parentControlsLifetime = () => !reconciled || mounted !== filter;
export const cleanupPrecedesDisposal = () => !destroyed || (cleaned && !mounted);
