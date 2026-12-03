"use client";

import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

const components: Components = {
  a({ href, children }) {
    if (href === "#guess") {
      return (
        <span className="guess" title="Rebuilt from context — not certain">
          {children}
        </span>
      );
    }
    if (href === "#inaudible") return <span className="inaudible">[inaudible]</span>;
    return (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  },
};

/**
 * Normalizes the LaTeX delimiters models and people use so KaTeX renders them:
 * \[…\] and one-line $$…$$ become display blocks, \(…\) becomes inline $…$.
 * Code fences and inline code are left untouched.
 */
export function normalizeMath(text: string): string {
  if (!/[$\\]/.test(text)) return text;
  const parts = text.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/g);
  return parts
    .map((part, i) => {
      if (i % 2 === 1) return part;
      return part
        .replace(/\\\[([\s\S]+?)\\\]/g, (_m, body: string) => `\n$$\n${body.trim()}\n$$\n`)
        .replace(/\\\(([\s\S]+?)\\\)/g, (_m, body: string) => `$${body.trim()}$`)
        .replace(/^([ \t]*(?:[-*+] |\d+[.)] )?)\$\$([^\n]+?)\$\$[ \t]*$/gm, (_m, lead: string, body: string) => {
          const indent = " ".repeat(lead.length);
          const head = lead.trim() ? `${lead.trimEnd()}\n` : "";
          return `${head}${indent}$$\n${indent}${body.trim()}\n${indent}$$`;
        });
    })
    .join("");
}

/** Turns the transcript markers into renderable spans. */
export function markTranscript(text: string): string {
  return text
    .replace(/\[\?\s*([^\]]*?)\s*\?\]/g, (_m, guess: string) => `[${guess.replace(/[[\]]/g, "")}](#guess)`)
    .replace(/\[inaudible\]/gi, "[inaudible](#inaudible)");
}

function MarkdownImpl({ children, className = "notes" }: { children: string; className?: string }) {
  return (
    <div className={className}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { strict: false, throwOnError: false }]]}
        components={components}
      >
        {normalizeMath(children)}
      </ReactMarkdown>
    </div>
  );
}

export const Markdown = memo(MarkdownImpl);
