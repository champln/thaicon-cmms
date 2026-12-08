import { validateReportPhotoSelection } from "./report-photo-validation";

export function imageSize(bytes: Uint8Array, type: string): [number, number] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (offset: number, count: number) => String.fromCharCode(...bytes.subarray(offset, offset + count));
  const checked = (width: number, height: number): [number, number] => {
    if (!width || !height || width * height > 16_000_000 || width > 16384 || height > 16384) {
      throw new Error("รูปมีความละเอียดเกินขนาดที่รองรับ");
    }
    return [width, height];
  };
  if (type === "image/png" && bytes.length >= 24 && view.getUint32(0) === 0x89504e47
    && view.getUint32(4) === 0x0d0a1a0a && ascii(12, 4) === "IHDR") {
    return checked(view.getUint32(16), view.getUint32(20));
  }
  if (type === "image/jpeg" && bytes[0] === 255 && bytes[1] === 216) {
    let i = 2;
    while (i + 3 < bytes.length && bytes[i++] === 255) {
      while (bytes[i] === 255) i++;
      const marker = bytes[i++];
      if (i + 2 > bytes.length || marker === 0xda || marker === 0xd9) break;
      const length = view.getUint16(i);
      if (length < 2 || i + length > bytes.length) break;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && length >= 7) {
        return checked(view.getUint16(i + 5), view.getUint16(i + 3));
      }
      i += length;
    }
  }
  if (type === "image/webp" && bytes.length >= 30 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP") {
    switch (ascii(12, 4)) {
      case "VP8X": {
        const dimension = (i: number) => 1 + bytes[i] + bytes[i + 1] * 256 + bytes[i + 2] * 65536;
        return checked(dimension(24), dimension(27));
      }
      case "VP8L":
        if (bytes[20] === 0x2f) {
          const bits = view.getUint32(21, true);
          return checked((bits & 16383) + 1, ((bits >>> 14) & 16383) + 1);
        }
        break;
      case "VP8 ":
        if (bytes[23] === 157 && bytes[24] === 1 && bytes[25] === 42) {
          return checked(view.getUint16(26, true) & 16383, view.getUint16(28, true) & 16383);
        }
    }
  }
  throw new Error("รูปเสียหรือชนิดไฟล์ไม่ตรงกับเนื้อหา");
}

export async function preparePhotos(existing: number, files: File[]) {
  validateReportPhotoSelection(existing, files);
  const photos = [];
  for (const file of files) {
    imageSize(new Uint8Array(await file.arrayBuffer()), file.type);
    const bitmap = await createImageBitmap(file);
    try {
      if (bitmap.width * bitmap.height > 16_000_000) throw new Error("รูปมีความละเอียดเกินขนาดที่รองรับ");
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("ประมวลผลรูปไม่ได้");
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.85));
      if (!blob || blob.type !== "image/jpeg" || blob.size < 1 || blob.size > 2_000_000) throw new Error("บันทึกรูปไม่ได้");
      photos.push({ id: crypto.randomUUID(), blob });
    } finally {
      bitmap.close();
    }
  }
  return photos;
}
