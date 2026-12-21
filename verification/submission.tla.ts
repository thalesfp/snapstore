// One save and at most one replacement. An invalid attempt claims the
// feedback slot without cancelling the in-flight save.
let attempts = 0;
let feedbackOwner = 0;
export let pending = 0;
export let invalid = false;
export let feedback = "idle";
let published = 0;

export function submit(valid: boolean) {
  if (attempts === 2) return;
  attempts += 1;
  invalid = !valid;
  published = 0;
  feedbackOwner = valid ? attempts : 0;
  feedback = valid ? "loading" : "idle";
  if (valid) pending = attempts;
}

export function reply(id: 1 | 2, success: boolean) {
  if (id !== pending) return;
  pending = 0;
  if (id === feedbackOwner) {
    published = id;
    feedback = success ? "ready" : "error";
  }
}

export function reset() {
  feedbackOwner = 0;
  pending = 0;
  published = 0;
  invalid = false;
  feedback = "idle";
}

export const invalidHidesPreviousOutcome = () => !invalid || feedback === "idle";
export const publishedCurrentAttempt = () => published === 0 || (published === attempts && !invalid);
export const loadingHasOwner = () => feedback !== "loading" || (pending !== 0 && pending === feedbackOwner);
export const finishedAttemptIsVisible = () => feedbackOwner === 0 || pending !== 0 || published === feedbackOwner;
