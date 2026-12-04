/* Browser-only helpers: shrink a phone photo before it's uploaded. */

/** Draw a photo into a JPEG no larger than `max` px on its longest side. */
export async function toJpeg(src: ImageBitmap | HTMLImageElement, max: number, quality: number): Promise<{ blob: Blob; w: number; h: number }> {
  const sw = "naturalWidth" in src ? src.naturalWidth : src.width;
  const sh = "naturalHeight" in src ? src.naturalHeight : src.height;
  const k = Math.min(1, max / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * k));
  const h = Math.max(1, Math.round(sh * k));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, w, h);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", quality));
  if (!blob) throw new Error("encode");
  return { blob, w, h };
}

/** Open a picked file as an image, upright (phones store rotation separately). */
export async function openImage(file: File): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }
}


/** A picked photo as the full JPEG (≤ 1280 px) and thumbnail (≤ 480 px) the upload route expects. */
export async function preparePhoto(file: File) {
  const img = await openImage(file);
  const full = await toJpeg(img, 1280, 0.82);
  const thumb = await toJpeg(img, 480, 0.75);
  return { full, thumb };
}
