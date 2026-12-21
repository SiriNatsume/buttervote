import type { Metadata } from "next";
import { PageBreadcrumb } from "@/components/page-breadcrumb";
import { HallOfFameGallery } from "@/components/hall-of-fame-gallery";
import { resolveHallOfFamePoster } from "@/lib/hall-of-fame";
import { resultDestinationHref } from "@/lib/competition-results";
import { createPublicClient } from "@/lib/supabase/public";
import { HISTORY_OVERVIEW_HREF, SITE_SECTION_LABELS } from "@/lib/navigation-layout";

// This page already renders live entries on every request. Declare that before
// the SDK can catch Next's no-store prerender probe as a database error.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "冠军殿堂 | Butter Vote",
  description: "浏览 Butter Vote 历届赛事胜者海报。",
};

export default async function HallOfFamePage() {
  const { data: entries, error } = await createPublicClient().rpc("get_public_hall_of_fame");
  if (error) console.error("[hall-of-fame] public entries query failed", error.message);

  const items = (entries ?? []).flatMap(entry => {
    const poster = resolveHallOfFamePoster(entry.poster_path, entry.thumbnail_path, {
      result_id: entry.result_id,
      has_image: entry.result_has_image,
      revision: entry.result_revision,
    });
    return poster ? [{
      id: entry.id,
      characterId: entry.character_id,
      journeyHref: resultDestinationHref(entry.page_slug, entry.homepage_group_id),
      eventTitle: entry.event_title,
      winnerName: entry.winner_name,
      workName: entry.work_name,
      posterUrl: poster.posterUrl,
      thumbnailUrl: poster.thumbnailUrl,
    }] : [];
  });

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
      <PageBreadcrumb items={[{ label: SITE_SECTION_LABELS.history, href: HISTORY_OVERVIEW_HREF }, { label: "冠军殿堂" }]} section="history" />
      <div className="mb-8 max-w-2xl">
        <p className="text-sm font-medium text-[#B7792C]">历届冠军</p>
        <h1 className="mt-2 text-4xl font-semibold tracking-normal text-[#5C321E] sm:text-5xl">冠军殿堂</h1>
        <p className="mt-4 text-muted-foreground">向历代萌王致敬。</p>
      </div>
      <div className="min-w-0 overflow-hidden">
        <HallOfFameGallery
          items={items}
          errorMessage={error ? "暂时无法读取冠军殿堂内容，请稍后重试。" : null}
        />
      </div>
    </div>
  );
}
