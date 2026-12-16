export type TalkImage = {
  mimeType: "image/jpeg";
  data: string;
  preview: string;
};

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const value = typeof reader.result === "string" ? reader.result : "";
      const comma = value.indexOf(",");
      resolve(comma >= 0 ? value.slice(comma + 1) : "");
    };
    reader.onerror = () => reject(new Error("这张图读不了。"));
    reader.readAsDataURL(blob);
  });
}

/** One reference picture, shrunk to a jpeg the model can actually take. */
export async function readPastedImage(file: Blob): Promise<TalkImage> {
  if (!file.type.startsWith("image/")) throw new Error("这张图读不了。");
  const bitmap = await createImageBitmap(file);
  try {
    const max = 1600;
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("这张图读不了。");
    context.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (!blob || blob.size > 1_200_000) throw new Error(blob ? "这张图太大。" : "这张图读不了。");
    const data = await blobToBase64(blob);
    if (!data) throw new Error("这张图读不了。");
    return { mimeType: "image/jpeg", data, preview: URL.createObjectURL(blob) };
  } finally {
    bitmap.close();
  }
}
