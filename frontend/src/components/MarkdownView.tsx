"use client";

import React from "react";
import { cn } from "@/lib/utils";

interface MarkdownViewProps {
  content: string;
  className?: string;
}

function renderInline(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|https?:\/\/[^\s)]+)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      parts.push(
        <strong key={key++} className="font-semibold text-[var(--z-ink-900)]">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith("*") && token.endsWith("*") && token.length > 2) {
      parts.push(
        <em key={key++} className="italic text-[var(--z-ink-700)]">
          {token.slice(1, -1)}
        </em>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={key++}
          className="rounded bg-[var(--z-blue-50)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--z-blue-900)] border border-[var(--z-blue-200)]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("[")) {
      const m = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (m) {
        parts.push(
          <a
            key={key++}
            href={m[2]}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-[var(--z-blue-700)] underline decoration-[var(--z-blue-300)] underline-offset-2 hover:text-[var(--z-blue-900)]"
          >
            {m[1]}
          </a>
        );
      } else {
        parts.push(token);
      }
    } else if (token.startsWith("http")) {
      parts.push(
        <a
          key={key++}
          href={token}
          target="_blank"
          rel="noreferrer"
          className="break-all font-mono text-[11px] text-[var(--z-blue-700)] underline decoration-[var(--z-blue-300)] underline-offset-2 hover:text-[var(--z-blue-900)]"
        >
          {token}
        </a>
      );
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

export function MarkdownView({ content, className }: MarkdownViewProps) {
  const lines = (content || "").split(/\r?\n/);
  const elements: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trimEnd();

    if (!line.trim()) {
      i++;
      continue;
    }

    if (line.trim() === "---" || line.trim() === "***") {
      elements.push(
        <hr key={`hr-${i}`} className="my-3 border-[var(--border-subtle)]" />
      );
      i++;
      continue;
    }

    if (line.startsWith("#### ")) {
      elements.push(
        <h4
          key={`h4-${i}`}
          className="mt-3 mb-1 text-xs font-bold text-[var(--z-ink-900)]"
        >
          {renderInline(line.slice(5))}
        </h4>
      );
      i++;
      continue;
    }

    if (line.startsWith("### ")) {
      elements.push(
        <h3
          key={`h3-${i}`}
          className="mt-4 mb-1.5 text-xs font-bold uppercase tracking-wider text-[var(--z-blue-900)]"
        >
          {renderInline(line.slice(4))}
        </h3>
      );
      i++;
      continue;
    }

    if (line.startsWith("## ")) {
      elements.push(
        <h2
          key={`h2-${i}`}
          className="mt-5 mb-2 border-b border-[var(--border-subtle)] pb-1 text-sm font-semibold text-[var(--z-ink-900)]"
        >
          {renderInline(line.slice(3))}
        </h2>
      );
      i++;
      continue;
    }

    if (line.startsWith("# ")) {
      elements.push(
        <h1
          key={`h1-${i}`}
          className="mb-3 text-base font-bold tracking-tight text-[var(--z-blue-900)]"
        >
          {renderInline(line.slice(2))}
        </h1>
      );
      i++;
      continue;
    }

    // Markdown table
    if (line.trim().startsWith("|") && i + 1 < lines.length && lines[i + 1].includes("---")) {
      const headerCells = line
        .trim()
        .replace(/^\||\|$/g, "")
        .split("|")
        .map((c) => c.trim());
      i += 2; // skip header + separator
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(
          lines[i]
            .trim()
            .replace(/^\||\|$/g, "")
            .split("|")
            .map((c) => c.trim())
        );
        i++;
      }
      elements.push(
        <div
          key={`tbl-${i}`}
          className="my-3 overflow-x-auto rounded-xl border border-[var(--border-subtle)]"
        >
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--z-blue-50)] text-[var(--z-blue-900)]">
              <tr>
                {headerCells.map((h, idx) => (
                  <th key={idx} className="px-3 py-2 font-semibold">
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] bg-white">
              {rows.map((r, rIdx) => (
                <tr key={rIdx}>
                  {r.map((cell, cIdx) => (
                    <td key={cIdx} className="px-3 py-2 text-[var(--z-ink-700)]">
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Bullet list
    if (/^[-*]\s+/.test(line.trim())) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ""));
        i++;
      }
      elements.push(
        <ul
          key={`ul-${i}`}
          className="my-2 space-y-1.5 pl-4 text-xs leading-relaxed text-[var(--z-ink-700)] list-disc marker:text-[var(--z-blue-500)]"
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Numbered list
    if (/^\d+\.\s+/.test(line.trim())) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i++;
      }
      elements.push(
        <ol
          key={`ol-${i}`}
          className="my-2 space-y-1.5 pl-5 text-xs leading-relaxed text-[var(--z-ink-700)] list-decimal marker:font-semibold marker:text-[var(--z-blue-700)]"
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>
      );
      continue;
    }

    elements.push(
      <p
        key={`p-${i}`}
        className="my-2 text-xs leading-relaxed text-[var(--z-ink-700)]"
      >
        {renderInline(line)}
      </p>
    );
    i++;
  }

  return <div className={cn("max-w-none", className)}>{elements}</div>;
}
