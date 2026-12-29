export function find<Type extends Element = HTMLElement>(root: ParentNode, selector: string): Type {
  const element = root.querySelector<Type>(selector);
  if (!element) throw new Error(`Nothing matches ${selector}`);
  return element;
}

/** Sets an element's text, leaving the DOM alone if it already says so. */
export function setText(element: Element, text: string) {
  if (element.textContent !== text) element.textContent = text;
}
