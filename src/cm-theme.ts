// CodeMirror theme for code blocks. Colours come from CSS variables, so the
// same theme follows the app's light/dark switch without rebuilding editors.
import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

const chrome = EditorView.theme({
  "&": {
    backgroundColor: "transparent",
    color: "var(--code-fg)",
    fontSize: "13.5px",
  },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.6" },
  ".cm-content": { padding: "0", caretColor: "var(--fg)" },
  ".cm-line": { padding: "0" },
  ".cm-gutters": { display: "none" },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "transparent" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--fg)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
    { backgroundColor: "var(--selection) !important" },
  ".cm-matchingBracket": {
    backgroundColor: "var(--hover)",
    outline: "1px solid var(--border)",
  },
  ".cm-foldPlaceholder": { background: "var(--hover)", border: "none", color: "var(--muted)" },
  ".cm-tooltip": {
    background: "var(--surface-2)",
    border: "1px solid var(--border)",
    color: "var(--fg)",
  },
});

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword], color: "var(--syn-keyword)" },
  { tag: [t.propertyName, t.attributeName, t.definition(t.propertyName)], color: "var(--syn-key)" },
  { tag: [t.string, t.special(t.string), t.regexp, t.inserted], color: "var(--syn-string)" },
  { tag: [t.number, t.bool, t.null, t.atom, t.unit, t.color], color: "var(--syn-number)" },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment, t.meta], color: "var(--syn-comment)" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.standard(t.variableName), t.macroName], color: "var(--syn-fn)" },
  { tag: [t.typeName, t.className, t.namespace, t.self], color: "var(--syn-type)" },
  { tag: [t.tagName, t.deleted], color: "var(--syn-tag)" },
  { tag: [t.variableName, t.labelName], color: "var(--syn-var)" },
  { tag: [t.operator, t.punctuation, t.bracket, t.separator], color: "var(--code-fg)" },
  { tag: t.heading, color: "var(--syn-key)", fontWeight: "600" },
  { tag: t.link, color: "var(--link)", textDecoration: "underline" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: t.invalid, color: "#f87171" },
]);

export const codeTheme = [chrome, syntaxHighlighting(highlight)];
