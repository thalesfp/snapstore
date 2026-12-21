// Two mounted consumers of the same computed permission. A notification
// means their selected value changed. The owner is shared by both readers.
export let admin = false;
export let user = false;
export let owner = false;
export let first = true;
export let second = true;
export let firstValue = true;
export let secondValue = true;
let followsIds = true;
let sharedAlive = true;
let firstDestroyed = false;
let secondDestroyed = false;
let stray = false;

export function change(field: "admin" | "owner" | "user") {
  if (field === "admin") admin = !admin;
  if (field === "user") user = !user;
  if (field === "owner") owner = !owner;
  const refresh = field === "admin" || followsIds;
  if (refresh) {
    if (field !== "admin" && admin) stray = true;
    followsIds = !admin;
    if (first) firstValue = admin || user === owner;
    if (second) secondValue = admin || user === owner;
  }
}

export function unmount(row: 1 | 2) {
  if (row === 1 && first) {
    first = false;
    firstDestroyed = true;
  }
  if (row === 2 && second) {
    second = false;
    secondDestroyed = true;
  }
}

export const firstCurrent = () => !first || firstValue === (admin || user === owner);
export const secondCurrent = () => !second || secondValue === (admin || user === owner);
export const trackingFollowsBranch = () => followsIds !== admin && !stray;
export const independentLifetimes = () => sharedAlive && first !== firstDestroyed && second !== secondDestroyed;
