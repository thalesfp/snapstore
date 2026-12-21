// A mounted editor starts with a draft. Explore up to two further edits,
// including edits while a save is pending. A failed save can be retried.
let revision = 1;
export let draft = 1;
export let editing = true;
export let pending = 0;
let accepted = 0;
export let failed = false;
let inFlight = 0;

export function edit() {
  if (!editing || revision === 3) return;
  revision += 1;
  draft = revision;
}

export function submit() {
  if (!editing || pending !== 0) return;
  pending = draft;
  inFlight += 1;
  failed = false;
}

export function reply(success: boolean) {
  if (pending === 0) return;
  inFlight -= 1;
  failed = !success;
  if (success) {
    accepted = pending;
    if (draft === pending) {
      editing = false;
      draft = 0;
    }
  }
  pending = 0;
}

export const singleSubmission = () => inFlight === (pending === 0 ? 0 : 1);
export const failureKeepsDraft = () => !failed || (editing && draft === revision);
export const unsavedRevisionSurvives = () => accepted === revision || (editing && draft === revision);
export const latestSaveClosesEditor = () => accepted !== revision || (!editing && draft === 0);
