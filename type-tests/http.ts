import { HttpStore } from "@snapstore/http";

type State = { notes: string[]; count: number; author?: { tags: string[] } | null };

class Notes extends HttpStore<State> {
  async load() {
    const response = await this.request<string[]>({ url: "/", target: "notes" });
    if (response.ok) {
      // @ts-expect-error Targeted requests return readonly data.
      response.data.push("hidden");
    }
    const inferred = await this.request({ url: "/", target: "notes", fallback: [] });
    if (inferred.ok) {
      const rows: readonly string[] = inferred.data;
      // @ts-expect-error Inference must protect the array too.
      inferred.data.pop();
    }
    this.request({ url: "/", target: "author", fallback: null });
    this.request<{ tags: string[] }>({ url: "/", target: "author" });
    this.request({ url: "/", target: "author.tags", fallback: ["a"] });
    // @ts-expect-error A string response cannot overwrite a numeric count.
    this.request<string[]>({ url: "/", target: "count" });
    // @ts-expect-error Every possible response has to fit the target.
    this.request<string[] | number>({ url: "/", target: "count" });
    // @ts-expect-error The fallback must have the target type.
    this.request({ url: "/", target: "count", fallback: "bad" });
    // @ts-expect-error Either set a target or provide a callback.
    this.request({ url: "/", target: "count", onSuccess: () => {} });
    this.request<number>({ url: "/", onSuccess: count => count.toFixed(2) });
  }
}
