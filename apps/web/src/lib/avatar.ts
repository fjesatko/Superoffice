export async function resizeAvatarToDataUrl(file: File, size = 160): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Obrázek nelze načíst.'));
      el.src = objectUrl;
    });
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas není dostupný.');

    const srcSide = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - srcSide) / 2;
    const sy = (img.naturalHeight - srcSide) / 2;
    ctx.drawImage(img, sx, sy, srcSide, srcSide, 0, 0, size, size);
    return canvas.toDataURL('image/webp', 0.85);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
