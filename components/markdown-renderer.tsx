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
}: {
  source: string;
  className?: string;
  results?: Record<string, ResultDetail | null>;
  preview?: boolean;
  loadingResults?: boolean;
}) {
  const headingSlugger = createMarkdownHeadingSlugger();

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
    return <pre {...props}>{children}</pre>;
  }

  return (
    <div className={cn("markdown-content", className)}>
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm, remarkImageWidth]}
        rehypePlugins={[[rehypeHighlight, { plainText: ["result"] }], [rehypeSanitize, sanitizeSchema]]}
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
