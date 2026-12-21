import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  MarkdownRenderer,
  sanitizeMarkdownUrl,
} from "../components/markdown-renderer";
import { extractMarkdownHeadings } from "../lib/markdown-headings";
import {
  PAGE_ASSET_DEFAULT_VISIBILITY,
  defaultPageAssetVisibilityForPage,
  pageAssetStoragePath,
} from "../lib/page-assets";
import { validatePageAssetFile } from "../lib/security/page-asset-file-core";
import { sitePageInputSchema } from "../lib/validation/site-page";

test("Markdown URL sanitizer rejects executable and protocol-relative URLs", () => {
  assert.equal(sanitizeMarkdownUrl("javascript:alert(1)", "href"), "");
  assert.equal(sanitizeMarkdownUrl("data:text/html,test", "src"), "");
  assert.equal(sanitizeMarkdownUrl("//evil.example/x", "href"), "");
  assert.equal(sanitizeMarkdownUrl("https://example.com/x", "href"), "https://example.com/x");
  assert.equal(sanitizeMarkdownUrl("/api/page-assets/abc", "src"), "/api/page-assets/abc");
  assert.equal(sanitizeMarkdownUrl("mailto:test@example.com", "href"), "mailto:test@example.com");
  assert.equal(sanitizeMarkdownUrl("mailto:test@example.com", "src"), "");
});

test("Markdown renderer never executes or preserves native HTML", () => {
  const output = renderToStaticMarkup(
    createElement(MarkdownRenderer, {
      source:
        '<script>alert("xss")</script>\n\n<img src=x onerror="alert(1)">\n\n[bad](javascript:alert(2))\n\n| A | B |\n| - | - |\n| 1 | 2 |',
    }),
  );
  assert.equal(output.includes("<script"), false);
  assert.equal(output.includes("onerror"), false);
  assert.equal(output.includes("javascript:"), false);
  assert.equal(output.includes("<table>"), true);
});

test("Markdown image width works with inline and reference images", () => {
  const source = [
    "| Poster |",
    "| --- |",
    "| ![Poster](/api/page-assets/abc){width=480} caption |",
    "",
    "![Cover][cover]{width=240}",
    "",
    '[cover]: /cover.png "Cover art"',
  ].join("\n");
  const output = renderToStaticMarkup(createElement(MarkdownRenderer, { source }));

  assert.match(output, /<img [^>]*src="\/api\/page-assets\/abc"[^>]*width="480"[^>]*\/> caption/);
  assert.match(output, /<img [^>]*src="\/cover\.png"[^>]*width="240"/);
  assert.match(output, /title="Cover art"/);
  assert.doesNotMatch(output, /\{width=/);
});

test("Markdown image width preserves regular images and literal syntax", () => {
  const suffixes = [
    "",
    " {width=480}",
    "{width=0}",
    "{width=-1}",
    "{width=50%}",
    "{width=9007199254740992}",
    "\\{width=480}",
    "&#123;width=480}",
  ];
  for (const suffix of suffixes) {
    const source = `![Poster](/poster.png)${suffix}`;
    const output = renderToStaticMarkup(createElement(MarkdownRenderer, { source }));

    assert.match(output, /<img [^>]*src="\/poster\.png"/);
    assert.doesNotMatch(output, /\swidth="/);
    assert.equal(output.includes("{width="), suffix.length > 0);
  }

  const source = "`![Poster](/poster.png){width=480}`";
  const output = renderToStaticMarkup(createElement(MarkdownRenderer, { source }));
  assert.match(output, /<code>!\[Poster\]\(\/poster\.png\)\{width=480\}<\/code>/);
});

test("Markdown table of contents matches rendered heading anchors", () => {
  const source = [
    "# Page title",
    "## 安全规则",
    "### [Attachment rules](/files)",
    "## 安全规则",
    "## ![Poster](/poster.png){width=480} Gallery",
    "```md",
    "## Not a heading",
    "```",
  ].join("\n\n");
  const headings = extractMarkdownHeadings(source);

  assert.deepEqual(headings, [
    { depth: 1, id: "page-title", text: "Page title" },
    { depth: 2, id: "安全规则", text: "安全规则" },
    { depth: 3, id: "attachment-rules", text: "Attachment rules" },
    { depth: 2, id: "安全规则-1", text: "安全规则" },
    { depth: 2, id: "poster-gallery", text: "Poster Gallery" },
  ]);

  const output = renderToStaticMarkup(createElement(MarkdownRenderer, { source }));
  for (const heading of headings) {
    assert.equal(output.includes(`id="${heading.id}"`), true);
  }
  assert.equal(output.includes('id="not-a-heading"'), false);
});

test("site page validation only accepts normalized ASCII slugs", () => {
  const base = {
    title: "Rules",
    description: "",
    contentMarkdown: "# Rules",
    visibility: "admin_only" as const,
  };
  assert.equal(sitePageInputSchema.safeParse({ ...base, slug: "rules-2026" }).success, true);
  assert.equal(sitePageInputSchema.safeParse({ ...base, slug: "规则" }).success, false);
  assert.equal(sitePageInputSchema.safeParse({ ...base, slug: "rules--2026" }).success, false);
  assert.equal(sitePageInputSchema.safeParse({ ...base, slug: "../rules" }).success, false);
});

test("site page concurrency timestamp accepts Supabase timezone offsets", () => {
  const parsed = sitePageInputSchema.safeParse({
    pageId: "4e8e7f2b-920a-4fb3-840a-59d6b5be4035",
    title: "规则测试",
    description: "Test Rules",
    slug: "tournament-rules",
    contentMarkdown: "略",
    visibility: "public",
    expectedUpdatedAt: "2026-07-16T17:03:49.741632+00:00",
  });

  assert.equal(parsed.success, true);
});

test("site pages accept regular and wide display widths while older callers may omit the setting", () => {
  const base = { title: "Historical results", slug: "history", contentMarkdown: "# Results", visibility: "public" };
  assert.equal(sitePageInputSchema.parse(base).contentWidth, undefined);
  assert.equal(sitePageInputSchema.parse({ ...base, contentWidth: "regular" }).contentWidth, "regular");
  assert.equal(sitePageInputSchema.parse({ ...base, contentWidth: "wide" }).contentWidth, "wide");
  assert.equal(sitePageInputSchema.safeParse({ ...base, contentWidth: "full" }).success, false);
});

test("page editor attachments inherit the page visibility and fail closed", () => {
  assert.equal(PAGE_ASSET_DEFAULT_VISIBILITY, "admin_only");
  assert.equal(defaultPageAssetVisibilityForPage("admin_only"), "admin_only");
  assert.equal(defaultPageAssetVisibilityForPage("public"), "public");
});

test("page asset validation checks actual file signatures", async () => {
  const pdf = new File([new TextEncoder().encode("%PDF-1.7\n")], "rules.pdf", {
    type: "application/pdf",
  });
  const validPdf = await validatePageAssetFile(pdf);
  assert.equal("error" in validPdf, false);

  const disguisedHtml = new File(
    [new TextEncoder().encode("<script>alert(1)</script>")],
    "attack.pdf",
    { type: "application/pdf" },
  );
  const invalidPdf = await validatePageAssetFile(disguisedHtml);
  assert.equal("error" in invalidPdf, true);
});

test("page asset storage paths never include browser-provided filenames", async () => {
  const assetId = "6e547b49-157c-46f1-95ab-4e14f05e4131";
  const originalFilename = "\u4eba\u5916\u676f\u7ae0\u7a0b\u5bf9\u9635\u56fe.pdf";
  const file = new File(
    [new TextEncoder().encode("%PDF-1.7\n")],
    originalFilename,
    { type: "application/pdf" },
  );
  const validation = await validatePageAssetFile(file);

  assert.equal("error" in validation, false);
  if ("error" in validation) return;

  assert.equal(validation.originalFilename, originalFilename);
  assert.equal(
    pageAssetStoragePath(assetId, validation.rule.extension),
    `assets/${assetId}/file.pdf`,
  );
  assert.match(
    pageAssetStoragePath(assetId, validation.rule.extension),
    /^[\x20-\x7e]+$/,
  );
  assert.throws(
    () => pageAssetStoragePath("../escape", validation.rule.extension),
    /Invalid page asset id/,
  );
});
