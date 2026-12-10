import "server-only";

import { createRequiredServiceClient } from "@/lib/supabase/service";
import { getNominationSourceError, type ContestCharacterPolicy, type NominationCharacterSelection } from "@/lib/validation/nomination-character";

export async function loadContestCharacterPolicies(ids: string[]) {
  if (!ids.length) return new Map<string, ContestCharacterPolicy>();
  const { data, error } = await createRequiredServiceClient()
    .rpc("get_contest_character_policies", { p_ids: [...new Set(ids)] });
  if (error) throw new Error("无法读取活动角色设置。", { cause: error });
  return new Map(data.map(row => [row.contest_id, row.policy]));
}

export async function getContestCharacterPolicy(id: string) {
  return (await loadContestCharacterPolicies([id])).get(id) ?? "optional";
}

export async function validateContestCharacterSelection(
  policy: ContestCharacterPolicy, selection: NominationCharacterSelection | null, checkFormalSources = true,
) {
  if (policy === "formal") return checkFormalSources ? getNominationSourceError(selection) : null;
  if (selection?.kind === "new") return "独立活动只能关联已有本站角色。";
  if (policy === "optional") return null;
  if (selection?.kind === "existing") {
    const { data, error } = await createRequiredServiceClient().from("character_external_refs")
      .select("external_id").eq("character_id", selection.id).limit(1);
    if (error) return "无法验证角色来源，请稍后重试。";
    if (data.length > 0) return null;
  }
  return "请选择已有外部来源的本站角色。";
}
