"use client";

import { ChangeEvent, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Cropper, { type Area, type Point } from "react-easy-crop";
import { ImagePlus, Search, UploadCloud } from "lucide-react";
import { toast } from "sonner";
import {
  getCroppedImageBlob,
  readFileAsDataURL,
  validateImageFile,
} from "@/lib/image/crop-image";
import { toUserFacingError } from "@/lib/action-error";
import { getPublicImageUrl } from "@/lib/image/image-url";
import { voteUploadForm } from "@/lib/image/vote-upload-form";
import { RESULT_IMAGE_HEIGHT, RESULT_IMAGE_MAX_BYTES, RESULT_IMAGE_WIDTH } from "@/lib/result-image";
import { cn } from "@/lib/utils";
import type { CharacterSearchItem } from "@/lib/character-search/types";
import { LoadingButton } from "@/components/loading-button";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Slider } from "@/components/ui/slider";

const CharacterSearchDialog = dynamic(
  () => import("@/components/character-search-dialog").then((module) => module.CharacterSearchDialog),
  { ssr: false, loading: () => <p role="status" className="text-xs text-muted-foreground">正在打开角色搜索…</p> },
);

export type ImageCropMode = "contest-cover" | "candidate-image" | "character-avatar" | "result-poster";
const MIN_CROP_ZOOM = 0.5;

export type ImageCropUploadProps = {
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
} & ({
  mode: "result-poster";
  currentUrl: string | null;
  saveImage: (image: Blob) => Promise<string>;
  allowSourceSearch?: never;
  characterSearchQuery?: never;
  onCharacterSelected?: never;
} | {
  mode: Exclude<ImageCropMode, "result-poster">;
  bucket?: string;
  storagePath: string;
  value?: {
    imagePath?: string | null;
    imageWidth?: number | null;
    imageHeight?: number | null;
    imageSize?: number | null;
    imageVersion?: number;
  };
  onUploaded: (result: {
    imagePath: string;
    imageWidth: number;
    imageHeight: number;
    imageSize: number;
    publicUrl: string;
  }) => void | Promise<void>;
  characterSearchQuery?: string;
  allowSourceSearch?: boolean;
  onCharacterSelected?: (item: CharacterSearchItem) => void;
});

const modeConfig: Record<
  ImageCropMode,
  {
    label: string;
    title: string;
    aspect: number;
    outputWidth: number;
    outputHeight: number;
    maxSizeBytes: number;
    previewClassName: string;
  }
> = {
  "contest-cover": {
    label: "上传封面",
    title: "裁剪活动封面",
    aspect: 16 / 9,
    outputWidth: 1280,
    outputHeight: 720,
    maxSizeBytes: 1024 * 1024,
    previewClassName: "aspect-video",
  },
  "candidate-image": {
    label: "上传图片",
    title: "裁剪候选项图片",
    aspect: 1,
    outputWidth: 768,
    outputHeight: 768,
    maxSizeBytes: 800 * 1024,
    previewClassName: "aspect-square",
  },
  "character-avatar": {
    label: "上传头像",
    title: "裁剪角色头像",
    aspect: 1,
    outputWidth: 768,
    outputHeight: 768,
    maxSizeBytes: 800 * 1024,
    previewClassName: "aspect-square",
  },
  "result-poster": {
    label: "上传图片",
    title: "裁剪赛事图片",
    aspect: RESULT_IMAGE_WIDTH / RESULT_IMAGE_HEIGHT,
    outputWidth: RESULT_IMAGE_WIDTH,
    outputHeight: RESULT_IMAGE_HEIGHT,
    maxSizeBytes: RESULT_IMAGE_MAX_BYTES,
    previewClassName: "aspect-[3/4]",
  },
};

export function ImageCropUpload(props: ImageCropUploadProps) {
  const { mode, disabled = false, onBusyChange, characterSearchQuery, allowSourceSearch = true,
    onCharacterSelected } = props;
  const sourceSearch = mode !== "contest-cover" && mode !== "result-poster" && allowSourceSearch;
  const value = props.mode === "result-poster" ? undefined : props.value;
  const inputRef = useRef<HTMLInputElement>(null);
  const config = modeConfig[mode];
  const [previewUrl, setPreviewUrl] = useState<string | null>(() => {
    if (props.mode === "result-poster") return props.currentUrl;
    const url = getPublicImageUrl(value?.imagePath);
    return url && value?.imageVersion ? `${url}?v=${value.imageVersion}` : url;
  });
  const [dialogOpen, setDialogOpen] = useState(false);
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const selectedCharacterRef = useRef<CharacterSearchItem | null>(null);
  const busyCallbackRef = useRef(onBusyChange);
  useEffect(() => { busyCallbackRef.current = onBusyChange; }, [onBusyChange]);
  useEffect(() => {
    busyCallbackRef.current?.(searchOpen || dialogOpen || isUploading);
    return () => busyCallbackRef.current?.(false);
  }, [searchOpen, dialogOpen, isUploading]);

  const outputMimeType = props.mode === "result-poster" || /\.jpe?g$/i.test(props.storagePath)
    ? "image/jpeg"
    : "image/webp";
  const outputFileName =
    outputMimeType === "image/jpeg" ? "image.jpg" : "image.webp";

  const metaText = value?.imageWidth && value?.imageHeight && value?.imageSize
    ? `${value.imageWidth} x ${value.imageHeight} · ${Math.round(value.imageSize / 1024)}KB`
    : null;

  async function prepareCrop(file: File, character: CharacterSearchItem | null = null) {
    validateImageFile(file);
    const dataUrl = await readFileAsDataURL(file);
    selectedCharacterRef.current = character;
    setImageSrc(dataUrl);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setCroppedAreaPixels(null);
    setDialogOpen(true);
  }

  async function handleCharacterSelect(character: CharacterSearchItem) {
    setError(null);
    if (character.source === "anilist") {
      // The CDN permits browser CORS reads, but can reject Worker IPs.
      // Validate its bytes before passing the image to the existing cropper.
      try {
        const { fetchCharacterImage } = await import("@/lib/character-search/image");
        const direct = await fetchCharacterImage(character.source, character.imageUrl);
        await prepareCrop(new File([direct.bytes], "character-image", { type: direct.contentType }), character);
        return;
      } catch {
        // Keep the authenticated proxy available when browser CORS is denied.
      }
    }
    const params = new URLSearchParams({ source: character.source, url: character.imageUrl });
    const response = await fetch(`/api/characters/image?${params}`, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) {
      const data = await response.json().catch(() => null) as { error?: string } | null;
      throw new Error(data?.error || "角色图片加载失败，请稍后重试。");
    }
    const blob = await response.blob();
    await prepareCrop(new File([blob], "character-image", { type: blob.type }), character);
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) {
      return;
    }

    try {
      setError(null);
      await prepareCrop(file);
    } catch (nextError) {
      const message = toUserFacingError(
        nextError instanceof Error ? nextError.message : "图片文件无效。",
      );
      setError(message);
      toast.error(message);
    }
  }

  async function handleConfirmCrop() {
    if (!imageSrc || !croppedAreaPixels) {
      setError("请先选择裁剪区域。");
      return;
    }

    setIsUploading(true);
    setError(null);

    try {
      const result = await getCroppedImageBlob({
        imageSrc,
        croppedAreaPixels,
        outputWidth: config.outputWidth,
        outputHeight: config.outputHeight,
        mimeType: outputMimeType,
        quality: 0.82,
        maxSizeBytes: config.maxSizeBytes,
      });

      let imageUrl: string;
      if (props.mode === "result-poster") {
        imageUrl = await props.saveImage(result.blob);
      } else {
        const { bucket = "vote-images", storagePath, onUploaded } = props;
        const formData = await voteUploadForm(bucket, storagePath, result.blob, outputFileName);
        const uploadResponse = await fetch("/api/uploads/vote-image", { method: "POST", body: formData });
        const uploadResult = (await uploadResponse.json().catch(() => null)) as
          | { publicUrl?: string; error?: string }
          | null;
        if (!uploadResponse.ok || !uploadResult?.publicUrl) {
          throw new Error(uploadResult?.error ?? "上传失败，请稍后重试。");
        }
        imageUrl = uploadResult.publicUrl;
        await onUploaded({
          imagePath: storagePath,
          imageWidth: result.width,
          imageHeight: result.height,
          imageSize: result.size,
          publicUrl: imageUrl,
        });
      }

      if (selectedCharacterRef.current) onCharacterSelected?.(selectedCharacterRef.current);
      selectedCharacterRef.current = null;

      setPreviewUrl(imageUrl);
      setDialogOpen(false);
      setImageSrc(null);
      toast.success("上传成功");
    } catch (nextError) {
      const message = toUserFacingError(
        nextError instanceof Error ? nextError.message : "上传失败，请稍后重试。",
      );
      setError(message);
      toast.error(message);
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <div className="space-y-3">
      <div
        className={cn(
          "relative overflow-hidden rounded-2xl border bg-muted",
          config.previewClassName,
        )}
      >
        {previewUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- Upload previews must display the selected original, including browser blob URLs.
          <img
            src={previewUrl}
            alt="已上传图片"
            className="size-full object-cover"
          />
        ) : (
          <div className="flex size-full items-center justify-center text-muted-foreground">
            <ImagePlus className="size-8" aria-hidden="true" />
          </div>
        )}
      </div>

      {metaText ? (
        <p className="text-xs text-muted-foreground">{metaText}</p>
      ) : null}

      {error ? (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        disabled={disabled || isUploading}
        onChange={handleFileChange}
      />
      <div className={mode === "candidate-image" && sourceSearch ? "grid grid-cols-2 gap-2" : "flex flex-wrap gap-2"}>
        <LoadingButton
          type="button"
          variant="outline"
          size={mode === "candidate-image" ? "sm" : "default"}
          className={mode === "candidate-image" ? "w-full min-w-0 gap-1 px-1" : undefined}
          disabled={disabled || isUploading}
          loading={isUploading}
          loadingText="上传中..."
          onClick={() => inputRef.current?.click()}
        >
          <UploadCloud className="size-4" />
          {previewUrl ? "替换图片" : config.label}
        </LoadingButton>
        {sourceSearch ? (
          <Button type="button" variant="outline" size="sm" className="w-full min-w-0 gap-1 px-1" disabled={disabled || isUploading}
            onClick={() => setSearchOpen(true)}>
            <Search className="size-4" />选择来源
          </Button>
        ) : null}
      </div>
      {sourceSearch && searchOpen ? <CharacterSearchDialog onClose={() => setSearchOpen(false)}
        initialQuery={characterSearchQuery} onSelect={handleCharacterSelect} /> : null}

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!isUploading) {
            setDialogOpen(open);
          }
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{config.title}</DialogTitle>
            <DialogDescription>
              输出 {config.outputWidth} x {config.outputHeight}
            </DialogDescription>
          </DialogHeader>
          {imageSrc ? (
            <div className="space-y-5">
              <div className="relative h-[360px] overflow-hidden rounded-2xl border bg-black">
                <Cropper
                  image={imageSrc}
                  crop={crop}
                  zoom={zoom}
                  minZoom={MIN_CROP_ZOOM}
                  maxZoom={3}
                  aspect={config.aspect}
                  onCropChange={setCrop}
                  onZoomChange={setZoom}
                  onCropComplete={(_, areaPixels) =>
                    setCroppedAreaPixels(areaPixels)
                  }
                />
              </div>
              <div className="space-y-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium">缩放</span>
                  <span className="text-muted-foreground">
                    {zoom.toFixed(1)}x
                  </span>
                </div>
                <Slider
                  value={[zoom]}
                  min={MIN_CROP_ZOOM}
                  max={3}
                  step={0.1}
                  disabled={isUploading}
                  onValueChange={(value) => setZoom(value[0] ?? 1)}
                />
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={isUploading}
                  onClick={() => setDialogOpen(false)}
                >
                  取消
                </Button>
                <LoadingButton
                  type="button"
                  disabled={isUploading}
                  loading={isUploading}
                  loadingText="上传中..."
                  onClick={handleConfirmCrop}
                >
                  确认裁剪
                </LoadingButton>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
