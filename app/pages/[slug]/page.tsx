import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Badge } from "@/components/ui/badge";
import { MarkdownRenderer } from "@/components/markdown-renderer";
import { PageTableOfContents } from "@/components/page-table-of-contents";
import { PageBreadcrumb } from "@/components/page-breadcrumb";
import { getCurrentProfile } from "@/lib/auth";
import { extractMarkdownHeadings } from "@/lib/markdown-headings";
import { parseCompetitionMarkup } from "@/lib/markdown-competition";
import { loadCompetitionCharacters } from "@/lib/markdown-competition-characters";
import { extractResultReferences } from "@/lib/markdown-result-references";
import { loadPublishedResults } from "@/lib/published-results";
import { pageVisibilityLabel } from "@/lib/site-pages";
import { getSiteNavigationData } from "@/lib/site-navigation";
import { HISTORY_OVERVIEW_HREF, SITE_SECTION_LABELS } from "@/lib/navigation-layout";
import { createClient } from "@/lib/supabase/server";
import { createRequiredServiceClient } from "@/lib/supabase/service";
import { cn } from "@/lib/utils";

const loadPage = cache(async (slug: string) => {
  const profile = await getCurrentProfile();
  // SECURITY CRITICAL: only a profile already verified as an administrator
  // may bypass page RLS to read admin-only content.
  const supabase =
    profile?.role === "admin"
      ? createRequiredServiceClient()
      : await createClient();
  const { data, error } = await supabase
    .from("site_pages")
    .select(
      "id,title,description,slug,content_markdown,content_width,visibility,published_at,updated_at",
    )
    .eq("slug", slug)
    .maybeSingle();

  if (error) console.error(`[site-pages] public lookup failed: ${error.message}`);
  return data;
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const page = await loadPage(slug);
  if (!page) return {};
  return {
    title: `${page.title} | Butter Vote`,
    description: page.description || undefined,
    robots: page.visibility === "public" ? undefined : { index: false, follow: false },
  };
}

export default async function SitePageRoute({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const page = await loadPage(slug);
  if (!page) notFound();
  const headings = extractMarkdownHeadings(page.content_markdown);
  const competitionMarkup = parseCompetitionMarkup(page.content_markdown);
  const [results, competitionCharacters, navigation] = await Promise.all([
    loadPublishedResults(extractResultReferences(page.content_markdown)),
    loadCompetitionCharacters(competitionMarkup.characterIds).catch(error => {
      console.error("[markdown-competition] character lookup failed", error);
      return {};
    }),
    getSiteNavigationData(),
  ]);
  const historical = navigation.historyLinks.some(item => item.targetType === "page" && item.targetId === page.id);
  const wide = page.content_width === "wide";

  return (
    <div className={cn("mx-auto w-full px-4 py-10 sm:px-6 sm:py-14", wide ? "max-w-[96rem]" : "max-w-7xl")}>
      <div
        className={
          wide
            ? headings.length > 0
              ? "mx-auto max-w-[80rem] min-[1400px]:grid min-[1400px]:max-w-none min-[1400px]:grid-cols-[12rem_minmax(0,80rem)] min-[1400px]:justify-center min-[1400px]:gap-8"
              : "mx-auto max-w-[80rem]"
            : headings.length > 0
              ? "lg:grid lg:grid-cols-[12rem_minmax(0,56rem)] lg:justify-center lg:gap-10"
              : "mx-auto max-w-4xl"
        }
      >
        {headings.length > 0 ? (
          <aside className={cn("hidden", wide ? "min-[1400px]:block" : "lg:block")}>
            <div className="sticky top-24">
              <PageTableOfContents headings={headings} />
            </div>
          </aside>
        ) : null}
        <article className={cn("min-w-0", wide && "markdown-page-wide")}>
          {historical && <PageBreadcrumb section="history" items={[{ label: SITE_SECTION_LABELS.history, href: HISTORY_OVERVIEW_HREF }, { label: page.title }]} />}
          <header className="mb-8 border-b border-[#E8DCC3] pb-6">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              {page.visibility === "admin_only" ? (
                <Badge variant="outline">{pageVisibilityLabel[page.visibility]}</Badge>
              ) : null}
            </div>
            <h1 className="text-3xl font-semibold leading-tight text-[#4A2B1B] sm:text-4xl">
              {page.title}
            </h1>
            {page.description ? (
              <p className="mt-4 text-base leading-7 text-muted-foreground">
                {page.description}
              </p>
            ) : null}
          </header>
          <MarkdownRenderer source={page.content_markdown} results={results} competitionMarkup={competitionMarkup} competitionCharacters={competitionCharacters} />
        </article>
      </div>
    </div>
  );
}
