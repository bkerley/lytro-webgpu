// How long each step of opening a photo took, for finding what is slow where.
import { el } from "./ui";

/** A list that fills in as steps finish. */
export function timings(list: HTMLElement) {
  list.replaceChildren();
  const total = el("dd");
  let sum = 0;

  const note = (label: string, text: string) => {
    if (!total.isConnected) list.append(el("dt", "Total"), total);
    total.previousElementSibling!.before(el("dt", label), el("dd", text));
  };
  const time = async <T>(label: string, work: () => Promise<T>): Promise<T> => {
    const start = performance.now();
    const result = await work();
    const took = performance.now() - start;
    note(label, seconds(took));
    total.textContent = seconds((sum += took));
    return result;
  };
  return { time, note };
}

export type Timings = ReturnType<typeof timings>;

const seconds = (ms: number) => `${(ms / 1000).toFixed(2)} s`;
