import React, {
  type ComponentPropsWithoutRef,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import ReactMarkdown, { type UrlTransform } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import type { Element } from "hast";
import { HistoricalBracketControl, HistoricalCompetitionTable, HistoricalMatchList } from "@/components/historical-competition";
import { competitionLanguages, parseCompetitionMarkup, type CompetitionCharacters, type CompetitionMarkup } from "@/lib/markdown-competition";
import { ResultStandings } from "@/components/result-standings";
import type { ResultDetail } from "@/lib/competition-results";
import { createMarkdownHeadingSlugger } from "@/lib/markdown-headings";
import { parseResultReference } from "@/lib/markdown-result-references";
import remarkImageWidth from "@/lib/remark-image-width";
import { cn } from "@/lib/utils";

const sanitizeSchema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    code: [
      ...(defaultSchema.attributes?.code ?? []),
      ["className", /^language-[\w-]+$/],
    ],
    span: [
      ...(defaultSchema.attributes?.span ?? []),
      ["className", /^hljs-[\w-]+$/],
    ],
    input: ["type", "checked", "disabled"],
  },
  protocols: {
    ...defaultSchema.protocols,
    href: ["http", "https", "mailto"],
    src: ["http", "https"],
  },
};

function isSafeRelativeUrl(value: string) {
  if (value.startsWith("//") || value.includes("\\")) return false;
  if (/[\u0000-\u001f\u007f]/.test(value)) return false;
  return (
    value.startsWith("/") ||
    value.startsWith("./") ||
    value.startsWith("../") ||
    value.startsWith("#")
  );
}

// SECURITY CRITICAL: Markdown links and images must not preserve executable
// protocols such as javascript:, data:, vbscript:, blob:, or file:.
export function sanitizeMarkdownUrl(value: string, key: string) {
  const normalized = value.trim();
  if (!normalized) return "";
  if (/[\u0000-\u001f\u007f]/.test(normalized)) return "";
  if (isSafeRelativeUrl(normalized)) return normalized;

  try {
    const parsed = new URL(normalized);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return normalized;
    }
    if (key === "href" && parsed.protocol === "mailto:") {
      return normalized;
    }
  } catch {
    return "";
  }

  return "";
}

export const safeMarkdownUrl: UrlTransform = sanitizeMarkdownUrl;

function SafeLink({ href, ...props }: ComponentPropsWithoutRef<"a">) {
  const external = href?.startsWith("http://") || href?.startsWith("https://");
  return (
    <a
      {...props}
      href={href}
      rel={external ? "noopener noreferrer" : undefined}
    />
  );
}

function MarkdownImage({
  alt,
  src,
  title,
  width,
}: ComponentPropsWithoutRef<"img">) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- Sanitized Markdown allows external images of unknown dimensions outside the optimizer allowlist.
    <img src={src} title={title} width={width} alt={alt ?? ""} loading="lazy" decoding="async" />
  );
}

function reactNodeText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(reactNodeText).join("");
  if (React.isValidElement<{ alt?: string; children?: ReactNode }>(node)) {
    if (node.type === MarkdownImage || node.type === "img") return node.props.alt ?? "";
    return reactNodeText(node.props.children);
  }
  return "";
}

type MarkdownHeadingProps = HTMLAttributes<HTMLHeadingElement> & { node?: unknown };

function createHeadingComponent(
  tag: "h1" | "h2" | "h3" | "h4" | "h5" | "h6",
  slugger: ReturnType<typeof createMarkdownHeadingSlugger>,
) {
  return function MarkdownHeading({ node: _node, children, className, ...props }: MarkdownHeadingProps) {
    void _node; // Strip the Markdown AST node instead of forwarding it to the DOM.
    return React.createElement(
      tag,
      {
        ...props,
        id: slugger.slug(reactNodeText(children)),
        className: cn("scroll-mt-24", className),
      },
      children,
    );
  };
}

export function MarkdownRenderer({
  source,
  className,
  results,
  preview = false,
  loadingResults = false,
  competitionMarkup,
  competitionCharacters,
  loadingCompetitionCharacters = false,
}: {
  source: string;
  className?: string;
  results?: Record<string, ResultDetail | null>;
  preview?: boolean;
  loadingResults?: boolean;
  competitionMarkup?: CompetitionMarkup;
  competitionCharacters?: CompetitionCharacters;
  loadingCompetitionCharacters?: boolean;
}) {
  const headingSlugger = createMarkdownHeadingSlugger();
  const markup = competitionMarkup ?? parseCompetitionMarkup(source);

  function competitionError(message: string, line?: number) {
    return <div role="status" className="historical-competition rounded-xl border border-dashed p-3 text-sm text-muted-foreground">
      {preview ? (line ? `第 ${line} 行：${message}` : message) : "历史赛果暂不可用。"}
    </div>;
  }

  function MarkdownPre({ node, children, ...props }: ComponentPropsWithoutRef<"pre"> & { node?: Element }) {
    const code = node?.children[0];
    if (code?.type === "element" && code.tagName === "code" &&
      Array.isArray(code.properties.className) && code.properties.className.includes("language-result")) {
      const content = code.children.map(child => child.type === "text" ? child.value : "").join("");
      const id = parseResultReference(content);
      const result = id ? results?.[id] : null;
      if (result) return <ResultStandings result={result} />;
      if (preview) {
        const message = !id ? "最终排名引用无效，请填写 Result ID。"
          : loadingResults ? "正在读取最终排名…" : "最终排名暂未公开或不可用。";
        return <div className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">{message}</div>;
      }
      return null;
    }
    if (code?.type === "element" && code.tagName === "code" &&
      Array.isArray(code.properties.className) &&
      competitionLanguages.some(language => (code.properties.className as string[]).includes(`language-${language}`))) {
      const offset = node?.position?.start.offset;
      const block = offset === undefined ? undefined : markup.blocks.get(offset);
      if (!block?.value || block.error) return competitionError(block?.error ?? "无效的历史赛果定义。", block?.line);
      if (loadingCompetitionCharacters) return competitionError("正在读取角色资料…", block.line);
      const value = block.value;
      const rows = value.kind === "bracket"
        ? Object.values(value.data.rounds).flat().flatMap(id => markup.matches.get(id)!.participants)
        : value.kind === "match"
          ? value.data.flatMap(match => match.participants)
          : value.data.participants;
      const missing = rows.find(row => !competitionCharacters?.[row.character]);
      if (missing || !competitionCharacters) return competitionError(`角色资料不可用：${missing?.character ?? ""}`, block.line);
      switch (value.kind) {
        case "match": return <HistoricalMatchList matches={value.data} characters={competitionCharacters} />;
        case "bracket": return <HistoricalBracketControl bracket={value.data} matches={markup.matches} characters={competitionCharacters} />;
        case "match-table":
        case "swiss-table": return <HistoricalCompetitionTable table={value.data} characters={competitionCharacters} />;
      }
    }
    return <pre {...props}>{children}</pre>;
  }

  return (
    <div className={cn("markdown-content", className)}>
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm, remarkImageWidth]}
        rehypePlugins={[[rehypeHighlight, { plainText: ["result", ...competitionLanguages] }], [rehypeSanitize, sanitizeSchema]]}
        urlTransform={safeMarkdownUrl}
        components={{
          a: SafeLink,
          h1: createHeadingComponent("h1", headingSlugger),
          h2: createHeadingComponent("h2", headingSlugger),
          h3: createHeadingComponent("h3", headingSlugger),
          h4: createHeadingComponent("h4", headingSlugger),
          h5: createHeadingComponent("h5", headingSlugger),
          h6: createHeadingComponent("h6", headingSlugger),
          img: MarkdownImage,
          pre: MarkdownPre,
          input: (props) => <input {...props} disabled />,
        }}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
