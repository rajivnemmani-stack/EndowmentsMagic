"use client";
import { Fragment, type ReactNode } from "react";
import { useI18n } from "./i18n";

/** Puts elements into a translated sentence: fillNodes(tr("Signed in as {name}"), { name: <b>Ravi</b> }). */
export function fillNodes(template: string, nodes: Record<string, ReactNode>): ReactNode {
  return template.split(/(\{\w+\})/).map((part, i) => {
    const key = /^\{(\w+)\}$/.exec(part)?.[1];
    return <Fragment key={i}>{key && key in nodes ? nodes[key] : part}</Fragment>;
  });
}

/** A translated sentence with parts that need their own markup: <Rich text="Receipts: {list}" parts={{ list: <b>…</b> }} />. */
export function Rich({ text, parts }: { text: string; parts: Record<string, ReactNode> }) {
  return fillNodes(useI18n().tr(text), parts);
}
