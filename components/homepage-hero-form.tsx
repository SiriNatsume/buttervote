"use client";

import { useState } from "react";
import { updateHomepageHeroAction } from "@/lib/actions/admin-actions";
import type { HomepageHeroValue } from "@/lib/types";
import { FormStatusFieldset } from "@/components/form-status-fieldset";
import { FormSubmitButton } from "@/components/form-submit-button";
import { TransitionActionForm } from "@/components/transition-action-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";

type Option = {
  id: string;
  label: string;
};
type HeroFeaturedType = NonNullable<HomepageHeroValue["featuredType"]>;

export function HomepageHeroForm({
  groups,
  contests,
  tournaments,
  results,
  value,
}: {
  groups: Option[];
  contests: Option[];
  tournaments: Option[];
  results: Option[];
  value?: HomepageHeroValue | null;
}) {
  const optionsByType: Record<HeroFeaturedType, Option[]> = { group: groups, contest: contests, tournament: tournaments, result: results };
  const fallbackType: HeroFeaturedType = groups.length > 0 ? "group"
    : contests.length > 0 ? "contest"
    : tournaments.length > 0 || results.length === 0 ? "tournament" : "result";
  const initialType = value?.featuredType && Object.hasOwn(optionsByType, value.featuredType)
    ? value.featuredType : fallbackType;
  const [featuredType, setFeaturedType] = useState<HeroFeaturedType>(initialType);
  const options = optionsByType[featuredType];
  const preferredId =
    value?.featuredType === initialType ? value?.featuredId : undefined;
  const initialId =
    preferredId && options.some((option) => option.id === preferredId)
      ? preferredId
      : options[0]?.id ?? "";
  const [featuredId, setFeaturedId] = useState(initialId);

  function handleTypeChange(nextType: HeroFeaturedType) {
    setFeaturedType(nextType);
    setFeaturedId(optionsByType[nextType][0]?.id ?? "");
  }

  return (
    <TransitionActionForm
      action={updateHomepageHeroAction}
      successMessage="首页 Hero 已保存"
    >
      <FormStatusFieldset className="space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label>推荐类型</Label>
            <Select
              name="featuredType"
              value={featuredType}
              onValueChange={(nextValue) =>
                handleTypeChange(nextValue as HeroFeaturedType)
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="group">活动组</SelectItem>
                <SelectItem value="contest">活动</SelectItem>
                <SelectItem value="tournament">赛事对阵图</SelectItem>
                <SelectItem value="result">最终排名</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>推荐对象</Label>
            <Select
              name="featuredId"
              value={featuredId}
              onValueChange={setFeaturedId}
            >
              <SelectTrigger>
                <SelectValue placeholder="选择对象" />
              </SelectTrigger>
              <SelectContent>
                {options.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="title">Hero 标题</Label>
          <Input
            id="title"
            name="title"
            defaultValue={value?.title ?? ""}
            placeholder="可选覆盖标题"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="description">Hero 简介</Label>
          <Textarea
            id="description"
            name="description"
            defaultValue={value?.description ?? ""}
            placeholder="可选覆盖简介"
          />
        </div>
        <Label className="flex items-center gap-3 rounded-2xl border border-[#EED8AA]/70 bg-[#FFF8E8]/60 p-4">
          <Checkbox
            name="showDescription"
            defaultChecked={value?.showDescription !== false}
          />
          <span>
            在首页 Hero 展示简介
            <span className="block text-xs leading-5 text-muted-foreground">
              关闭后隐藏 Hero 简介。
            </span>
          </span>
        </Label>
        <FormSubmitButton
          disabled={!featuredId}
          className="w-full sm:w-auto"
          loadingText="保存中..."
        >
          保存首页 Hero
        </FormSubmitButton>
      </FormStatusFieldset>
    </TransitionActionForm>
  );
}
