"use client";

import { useState } from "react";
import { updateCandidateImageByAdmin } from "@/lib/actions/admin-actions";
import { ImageCropUpload } from "@/components/image-crop-upload";

type ImageValue = {
  imagePath?: string | null;
  imageWidth?: number | null;
  imageHeight?: number | null;
  imageSize?: number | null;
};

export function CandidateImageUploader({
  candidateId,
  candidateName,
  value,
  allowSourceSearch = true,
}: {
  candidateId: string;
  candidateName?: string;
  value?: ImageValue;
  allowSourceSearch?: boolean;
}) {
  const [currentValue, setCurrentValue] = useState<ImageValue | undefined>(
    value,
  );

  return (
    <ImageCropUpload
      mode="candidate-image"
      characterSearchQuery={candidateName}
      allowSourceSearch={allowSourceSearch}
      storagePath={`candidates/${candidateId}/image.jpg`}
      value={currentValue}
      onUploaded={async (result) => {
        const response = await updateCandidateImageByAdmin(candidateId, {
          imagePath: result.imagePath,
          imageWidth: result.imageWidth,
          imageHeight: result.imageHeight,
          imageSize: result.imageSize,
        });

        if (!response.ok) {
          throw new Error(response.error);
        }

        setCurrentValue({
          imagePath: result.imagePath,
          imageWidth: result.imageWidth,
          imageHeight: result.imageHeight,
          imageSize: result.imageSize,
        });
      }}
    />
  );
}
