import type { Metadata } from "next";
import Link from "next/link";
import { Search, UserRound } from "lucide-react";
import { TablePagination } from "@/components/table-pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { VoteImage } from "@/components/vote-image";
import { searchCharacterDirectory } from "@/lib/characters";
import { getPublicImageUrl } from "@/lib/image/image-url";
import { characterDirectoryFilters, characterListPage } from "@/lib/validation/character";

export const metadata: Metadata = { title: "角色查询 | Butter Vote" };

type DirectorySearchParams = {
  name?: string | string[];
  work?: string | string[];
  page?: string | string[];
};

export default async function CharacterDirectoryPage({ searchParams }: {
  searchParams: Promise<DirectorySearchParams>;
}) {
  const params = await searchParams;
  const filters = characterDirectoryFilters.safeParse({ name: params.name ?? "", work: params.work ?? "" });
  const { name, work } = filters.success ? filters.data : { name: "", work: "" };
  const { items, page, totalCount, totalPages } = filters.success
    ? await searchCharacterDirectory(name, work, characterListPage.parse(params.page))
    : { items: [], page: 1, totalCount: 0, totalPages: 1 };
  const pageHref = (target: number) => {
    const query = new URLSearchParams();
    if (name) query.set("name", name);
    if (work) query.set("work", work);
    if (target > 1) query.set("page", String(target));
    const suffix = query.toString();
    return suffix ? `/characters?${suffix}` : "/characters";
  };

  return (
    <main className="mx-auto w-full max-w-5xl space-y-6 px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="text-3xl font-semibold">角色查询</h1>
      <form action="/characters" className="butter-panel grid gap-4 p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end sm:p-5">
        <div className="space-y-2">
          <Label htmlFor="character-name">角色名</Label>
          <Input id="character-name" name="name" type="search" defaultValue={name}
            placeholder="中文名、原文名或译名" maxLength={100} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="character-work">作品名</Label>
          <Input id="character-work" name="work" type="search" defaultValue={work}
            placeholder="所属作品名称" maxLength={100} />
        </div>
        <div className="flex items-center gap-2">
          <Button type="submit"><Search className="size-4" aria-hidden="true" /> 查询</Button>
          {(name || work || !filters.success) && (
            <Button asChild variant="ghost"><Link href="/characters">清空</Link></Button>
          )}
        </div>
      </form>
      {!filters.success ? (
        <p role="alert" className="rounded-xl border bg-card p-4 text-sm text-destructive">
          请分别输入一个角色名或作品名，每项最多 100 字。
        </p>
      ) : items.length === 0 ? (
        <p className="rounded-xl border bg-card p-4 text-sm text-muted-foreground">
          {name || work ? "未找到符合条件的角色。" : "暂无角色档案。"}
        </p>
      ) : (
        <ul aria-label="查询结果" className="grid gap-3 sm:grid-cols-2">
          {items.map(character => {
            const avatar = getPublicImageUrl(character.avatar_path);
            return (
              <li key={character.id} className="min-w-0">
                <Link href={`/characters/${character.id}`} prefetch={false}
                  className="flex h-full min-w-0 items-start gap-2.5 rounded-xl border bg-card p-3 transition-colors hover:border-primary/40 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <div className="size-12 shrink-0 overflow-hidden rounded-lg bg-muted sm:size-14">
                    {avatar ? (
                      <VoteImage src={avatar} alt="" width={56} height={56} loading="lazy" maxWidth={128}
                        sizes="(min-width: 640px) 56px, 48px" className="size-full object-cover" />
                    ) : (
                      <div className="butter-placeholder flex size-full items-center justify-center">
                        <UserRound className="size-5" aria-hidden="true" />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 space-y-1 break-words">
                    <p className="text-lg font-semibold leading-snug">
                      {character.name_zh}
                      {character.name_original && character.name_original !== character.name_zh && (
                        <span className="ml-2 text-xs font-normal text-muted-foreground">{character.name_original}</span>
                      )}
                    </p>
                    <p className="text-sm leading-relaxed">{character.work_names.join("、")}</p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {totalCount > 0 && (
        <TablePagination label="角色查询分页" totalCount={totalCount} itemCount={items.length}
          pageLabel={`第 ${page} / ${totalPages} 页`}
          previousHref={page > 1 ? pageHref(page - 1) : null} nextHref={page < totalPages ? pageHref(page + 1) : null} />
      )}
    </main>
  );
}
