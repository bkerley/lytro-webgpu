import type { Timings } from "./timings";

// textContent only: everything shown from files is untrusted
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

/** What one stage of processing contributes to the page. */
export interface Panel {
  label: string;
  /** fills the picture area */
  stage: HTMLElement;
  /** goes in the sidebar */
  controls: HTMLElement;
  /** sits between the file well and the tabs */
  tools?: HTMLElement;
  /** sits above the controls */
  histogram?: HTMLElement;
  /** slower work to start once the panel is up */
  background?(timed: Timings): Promise<void>;
  /** redraw after being hidden */
  show?(): void;
  destroy(): void;
}

interface SliderOptions {
  min: number;
  max: number;
  step: number;
  value: number;
  format?: (value: number) => string;
  change: () => void;
}

/** A labelled slider; double-click puts it back where it started. */
export function slider(label: string, { min, max, step, value, format = String, change }: SliderOptions) {
  const input = el("input");
  input.type = "range";
  Object.assign(input, { min: String(min), max: String(max), step: String(step), value: String(value) });
  input.ariaLabel = label;
  const output = el("output", format(value));
  const set = (next: number) => {
    input.value = String(next);
    output.textContent = format(Number(input.value));
  };
  input.addEventListener("input", () => {
    output.textContent = format(Number(input.value));
    change();
  });
  input.addEventListener("dblclick", () => {
    set(value);
    change();
  });
  const node = el("div");
  node.className = "slider";
  node.append(el("span", label), output, input);
  return { node, value: () => Number(input.value), set, reset: () => set(value) };
}

export function group(title: string, ...children: HTMLElement[]): HTMLElement {
  const node = el("section");
  node.className = "group";
  node.append(el("h2", title), ...children);
  return node;
}

/**
 * Where a pointer is over an `object-fit: contain` canvas, as fractions of the
 * picture rather than of the letterboxed element.
 */
export function pointInPicture(canvas: HTMLCanvasElement, e: MouseEvent): [number, number] {
  const box = canvas.getBoundingClientRect();
  const scale = Math.min(box.width / canvas.width, box.height / canvas.height);
  const width = canvas.width * scale;
  const height = canvas.height * scale;
  return [
    (e.clientX - box.left - (box.width - width) / 2) / width,
    (e.clientY - box.top - (box.height - height) / 2) / height,
  ];
}
