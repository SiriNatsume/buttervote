"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  LogIn,
  LogOut,
  Settings,
  UserRound,
  UsersRound,
} from "lucide-react";
import { logoutAction } from "@/lib/actions/auth-actions";
import { FormSubmitButton } from "@/components/form-submit-button";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { isVotePage } from "@/lib/vote-entry";

type MobileMenuProfile = {
  role: string;
  displayName: string;
  avatarUrl: string | null;
  hasRejectedNominations: boolean;
} | null;

export function SiteAccountMenu({ profile }: { profile: MobileMenuProfile }) {
  const pathname = usePathname();
  return <AccountMenu key={pathname} pathname={pathname} profile={profile} />;
}

function AccountMenu({ profile, pathname }: { profile: MobileMenuProfile; pathname: string }) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDetailsElement>(null);
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null);
  const avatarUrl = profile?.avatarUrl && profile.avatarUrl !== failedAvatarUrl ? profile.avatarUrl : null;
  const onVotePage = isVotePage(pathname);
  const hasRejectedNominations = Boolean(profile?.hasRejectedNominations);

  function close() {
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;

    function closeOutside(event: Event) {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) {
        setOpen(false);
      }
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      menuRef.current?.querySelector("summary")?.focus({ preventScroll: true });
    }

    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  if (!profile) {
    return (
      <Button asChild size="sm" className={cn("min-h-10", onVotePage && "max-lg:min-h-11")}>
        <Link href="/login"><LogIn className="size-4" />登录</Link>
      </Button>
    );
  }

  return (
    <details
      ref={menuRef}
      name="site-header-navigation"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="relative shrink-0"
    >
      <summary className={cn(
        "relative flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-xl border border-[#E9E1D2] bg-[#FFFEFA] py-1 pl-1 pr-2.5 text-[#49372C] transition-colors hover:bg-[#FFF3D0] [&::-webkit-details-marker]:hidden",
        onVotePage && "max-lg:min-h-11",
      )}>
        {avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- External QQ avatars load directly with no-referrer and an explicit error fallback.
          <img src={avatarUrl} alt="" onError={() => setFailedAvatarUrl(avatarUrl)} referrerPolicy="no-referrer"
            className="size-7 shrink-0 rounded-full bg-[#FFF0C0] object-cover lg:size-[30px]" />
        ) : (
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#FFF0C0] lg:size-[30px]">
            <UserRound className="size-4" aria-hidden="true" />
          </span>
        )}
        <span className={cn("max-w-16 truncate text-[11px] sm:max-w-32 sm:text-[13px]", onVotePage && "max-[359px]:sr-only")}>
          {profile.displayName}
        </span>
        <ChevronDown className="size-3 shrink-0 lg:size-3.5" aria-hidden="true" />
        {hasRejectedNominations ? (
          <span className="absolute -right-1 -top-1 size-2.5 rounded-full bg-red-500 ring-2 ring-[#FFFCF4]">
            <span className="sr-only">有被拒绝的提名</span>
          </span>
        ) : null}
      </summary>
      <div className="absolute right-0 top-full z-50 mt-3 max-h-[calc(100dvh-var(--site-header-height)-var(--site-bottom-nav-height)-env(safe-area-inset-bottom,0px)-1.5rem)] w-[min(86vw,20rem)] overflow-y-auto overscroll-contain rounded-2xl border border-[#EED8AA]/80 bg-[#FFFCF4] p-3 shadow-xl lg:max-h-[calc(100dvh-var(--site-header-height)-1.5rem)]">
        {profile ? (
          <div className="mb-3 flex items-center gap-3 rounded-xl bg-[#FFF8E8] p-3">
            {avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- Preserve no-referrer and direct loading for external QQ avatars.
              <img
                src={avatarUrl}
                alt="头像"
                onError={() => setFailedAvatarUrl(avatarUrl)}
                referrerPolicy="no-referrer"
                className="size-9 rounded-full border border-[#EED8AA] object-cover"
              />
            ) : null}
            <div className="min-w-0">
              <div className="truncate text-sm font-medium">
                {profile.displayName}
              </div>
              <div className="text-xs text-muted-foreground">
                {profile.role === "admin" ? "管理员" : "已登录"}
              </div>
            </div>
          </div>
        ) : null}

        <div className="grid gap-2">
          {profile ? (
            <Button asChild variant="view" className="justify-start">
              <Link
                href="/me/nominations"
                onClick={close}
                className="relative pr-7"
              >
                <UserRound className="size-4" />
                全部提名
                {profile.hasRejectedNominations ? (
                  <>
                    <span className="absolute right-3 top-1/2 size-2.5 -translate-y-1/2 rounded-full bg-red-500 ring-2 ring-[#FFFCF4]" />
                    <span className="sr-only">有被拒绝的提名</span>
                  </>
                ) : null}
              </Link>
            </Button>
          ) : null}
          {profile ? (
            <Button asChild variant="view" className="justify-start">
              <Link href="/me/groups" onClick={close}>
                <UsersRound className="size-4" />
                我的用户组
              </Link>
            </Button>
          ) : null}
          {profile?.role === "admin" ? (
            <Button asChild variant="ghost" className="justify-start">
              <Link href="/admin" onClick={close}>
                <Settings className="size-4" />
                管理
              </Link>
            </Button>
          ) : null}
          {profile ? (
            <form action={logoutAction} onSubmit={close}>
              <FormSubmitButton
                variant="outline"
                className="w-full justify-start"
                loadingText="退出中..."
              >
                <LogOut className="size-4" />
                退出登录
              </FormSubmitButton>
            </form>
          ) : (
            <Button asChild className="justify-start">
              <Link href="/login" onClick={close}>
                <LogIn className="size-4" />
                登录
              </Link>
            </Button>
          )}
        </div>
      </div>
    </details>
  );
}
