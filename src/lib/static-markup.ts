import { Fragment, isValidElement, type ReactNode } from "react";

// Turns a plain presentational component tree (only HTML elements, text and function
// components without hooks — like the agreement documents) into an HTML string. Used where a
// route handler needs a component's markup: Next.js doesn't allow react-dom/server there.
// Attributes are dropped on purpose; the page that embeds this brings its own styling.

const VOID = new Set(["br", "hr", "img", "input", "meta", "link"]);
const ALLOWED = /^(article|section|header|footer|div|span|p|h[1-6]|strong|em|b|i|u|small|ul|ol|li|dl|dt|dd|table|thead|tbody|tr|th|td|br|hr|blockquote|sup|sub)$/;

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function renderStatic(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number" || typeof node === "bigint") return escape(String(node));
  if (Array.isArray(node)) return node.map(renderStatic).join("");
  if (!isValidElement(node)) return "";

  const props = (node.props ?? {}) as { children?: ReactNode; className?: string };
  if (node.type === Fragment) return renderStatic(props.children);
  if (typeof node.type === "function") {
    // A function component with no hooks — call it for its output.
    return renderStatic((node.type as (p: unknown) => ReactNode)(props));
  }
  if (typeof node.type !== "string") return renderStatic(props.children);

  const tag = node.type.toLowerCase();
  // Unknown tags keep their content but lose the element.
  if (!ALLOWED.test(tag)) return renderStatic(props.children);
  // The one style the documents rely on: the typed signature shown in italics.
  const cls = typeof props.className === "string" && /\bitalic\b/.test(props.className) ? ' class="italic"' : "";
  if (VOID.has(tag)) return `<${tag}>`;
  return `<${tag}${cls}>${renderStatic(props.children)}</${tag}>`;
}
