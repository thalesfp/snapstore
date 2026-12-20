function isIndex(key: string): boolean {
  return /^(0|[1-9]\d*)$/.test(key) && Number(key) < 0xffffffff;
}

/**
 * Immutable update with structural sharing.
 * Only clones objects along the changed path; unchanged subtrees keep their references.
 */
export function applyUpdate<T extends object>(
  state: T,
  path: string,
  value: unknown,
  resized?: (path: string) => void,
): T {
  const segments = path.split(".");
  return updateAtPath(state, segments, 0, value, resized) as T;
}

function updateAtPath(
  current: unknown,
  segments: string[],
  index: number,
  value: unknown,
  resized?: (path: string) => void,
): unknown {
  if (index === segments.length) {
    // Functional updater support
    if (typeof value === "function") {
      return (value as (prev: unknown) => unknown)(current);
    }
    return value;
  }

  const key = segments[index];

  if (Array.isArray(current)) {
    if (key === "length" && index === segments.length - 1) {
      const length = updateAtPath(current.length, segments, index + 1, value);
      if (length === current.length) return current;
      if (typeof length !== "number") throw new RangeError("Invalid array length");
      const copy = current.slice();
      copy.length = length;
      resized?.(segments.slice(0, index).join("."));
      return copy;
    }
    if (!isIndex(key)) throw new RangeError(`Invalid array index: ${key}`);
    const i = Number(key);
    const next = updateAtPath(current[i], segments, index + 1, value, resized);
    if (Object.is(next, current[i])) { return current; }
    const copy = current.slice();
    copy[i] = next;
    if (copy.length !== current.length) resized?.(segments.slice(0, index).join("."));
    return copy;
  }

  if (current !== null && typeof current === "object") {
    const obj = current as Record<string, unknown>;
    const next = updateAtPath(obj[key], segments, index + 1, value, resized);
    if (Object.is(next, obj[key])) { return current; }
    return { ...obj, [key]: next };
  }

  // A missing parent has no runtime shape. Never turn an optional array into
  // a plain { length } object or assume that an object field is an array.
  if (key === "length" && index === segments.length - 1) {
    throw new TypeError("Initialize the parent before setting its length");
  }

  // Path doesn't exist yet: create an array for a numeric segment, else an object
  const next = updateAtPath(undefined, segments, index + 1, value, resized);
  if (isIndex(key)) {
    const arr: unknown[] = [];
    arr[Number(key)] = next;
    return arr;
  }
  return { [key]: next };
}

/** Read a value at a pre-split path. */
export function getAtSegments(state: unknown, segments: string[]): unknown {
  let current = state;
  for (const seg of segments) {
    if (current === null || current === undefined) { return undefined; }
    current = (current as Record<string, unknown>)[seg];
  }
  return current;
}

/** Read a value at a dot-separated path. */
export function getAtPath(state: unknown, path: string): unknown {
  if (path === "") { return state; }
  return getAtSegments(state, path.split("."));
}

/**
 * Wrap a value for `set()`/`applyUpdate` so it is stored verbatim.
 * Without this, function values are invoked as updaters (the documented
 * `Updater` contract). Every internal writer that passes through raw values
 * (reset, merge, derive, API target writes, form.setValue) must use it.
 */
export function storedValue<V>(value: V): () => V {
  return () => value;
}
