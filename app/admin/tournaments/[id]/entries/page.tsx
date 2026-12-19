import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { TournamentEntryBindingForm } from "@/components/tournament-entry-binding-form";
import { requireAdmin } from "@/lib/auth";
import { fetchAllRows, fetchRowsByIds } from "@/lib/supabase-pagination";
import { createRequiredServiceClient } from "@/lib/supabase/service";

export default async function TournamentEntriesPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) return notFound();
  const db = createRequiredServiceClient();
  const [{ data: event, error }, { data: entries, error: entriesError }] = await Promise.all([
    db.from("tournaments").select("id,name").eq("id", id.data).maybeSingle(),
    fetchAllRows(() => db.from("tournament_entries").select("id,root_candidate_id,characters(id,name_zh)")
      .eq("tournament_id", id.data).order("created_at").order("id")),
  ]);
  if (error || entriesError) throw new Error("读取参赛名单失败。", { cause: error ?? entriesError });
  if (!event) return notFound();
  const roots = entries?.map(entry => entry.root_candidate_id) ?? [];
  const { data: candidates, error: candidateError } = await fetchRowsByIds(roots, batch =>
    db.from("candidates").select("id,name").in("id", batch).order("id"));
  if (candidateError) throw new Error("读取候选项失败。", { cause: candidateError });
  const names = new Map(candidates.map(row => [row.id, row.name]));

  return (
    <section className="mx-auto max-w-5xl space-y-5 px-4 py-8">
      <Link href="/admin/tournaments" className="text-sm underline">返回赛制工具</Link>
      <h1 className="text-2xl font-semibold">{event.name}参赛名单</h1>
      {roots.length === 0 ? <p className="text-muted-foreground">尚无正式录取的参赛者。</p> : (
        <ul className="divide-y rounded-xl border bg-card">
          {entries.map(entry => {
            const name = names.get(entry.root_candidate_id) ?? entry.characters?.name_zh ?? "参赛者";
            return (
              <li key={entry.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-medium">{name}</p>
                  {entry.characters
                    ? <Link href={`/admin/characters/${entry.characters.id}`} className="text-sm underline">{entry.characters.name_zh}</Link>
                    : <p className="text-sm text-muted-foreground">待关联角色</p>}
                </div>
                <TournamentEntryBindingForm event={event.id} entry={entry.id} name={name} />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
