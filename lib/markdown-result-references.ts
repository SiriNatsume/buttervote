import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { unified } from "unified";
import { z } from "zod";

const resultId = z.string().uuid();

export function parseResultReference(content: string) {
  const parsed = resultId.safeParse(content.trim().toLowerCase());
  return parsed.success ? parsed.data : null;
}

type MarkdownNode = {
  type: string;
  lang?: string | null;
  value?: string;
  children?: MarkdownNode[];
};

export function extractResultReferences(source: string) {
  if (!source.includes("result")) return [];
  const tree = unified().use(remarkParse).use(remarkGfm).parse(source) as MarkdownNode;
  const ids = new Set<string>();
  function visit(node: MarkdownNode) {
    if (node.type === "code" && node.lang === "result") {
      const id = parseResultReference(node.value ?? "");
      if (id) ids.add(id);
    }
    node.children?.forEach(visit);
  }
  visit(tree);
  return [...ids];
}
