// textContent only: everything shown from files is untrusted
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

export function slider(label: string, min: number, max: number, step: number, value: number, change: () => void) {
  const input = el("input");
  input.type = "range";
  Object.assign(input, { min: String(min), max: String(max), step: String(step), value: String(value) });
  const output = el("output", String(value));
  input.addEventListener("input", () => {
    output.textContent = input.value;
    change();
  });
  const node = el("label", `${label} `);
  node.className = "control";
  node.append(input, output);
  return { node, value: () => Number(input.value) };
}
