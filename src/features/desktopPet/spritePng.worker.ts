// One local encode per worker. The caller terminates it on completion or failure.
self.onmessage = async ({ data: bitmap }: MessageEvent<ImageBitmap>) => {
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const renderer = canvas.getContext("bitmaprenderer");
    if (!renderer) throw new Error("无法创建精灵图编码画布");
    renderer.transferFromImageBitmap(bitmap);
    self.postMessage(await canvas.convertToBlob({ type: "image/png" }));
  } catch (error) {
    self.postMessage(error instanceof Error ? error.message : "PNG 编码失败");
  }
};
