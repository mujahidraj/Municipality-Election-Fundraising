/**
 * Generates crisp face-centered square logo and favicons (icon.png, apple-icon.png, favicon.ico, logo.png)
 * from the uploaded portrait image using `sharp`.
 */
import fs from "fs";
import path from "path";
import sharp from "sharp";

const SRC =
  process.argv[2] ||
  "C:/Users/RAJ/.gemini/antigravity/brain/b84988da-4069-45c8-bb82-f2a7b4f67027/.user_uploaded/media_1796386581045_37b5d6ee.jpg";

/** Wrap a 32x32 PNG buffer inside a valid ICO container header */
function pngToIco(pngBuf: Buffer, size = 32): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(1, 4); // 1 image

  const dir = Buffer.alloc(16);
  dir.writeUInt8(size === 256 ? 0 : size, 0); // width
  dir.writeUInt8(size === 256 ? 0 : size, 1); // height
  dir.writeUInt8(0, 2); // palette
  dir.writeUInt8(0, 3); // reserved
  dir.writeUInt16LE(1, 4); // color planes
  dir.writeUInt16LE(32, 6); // bits per pixel
  dir.writeUInt32LE(pngBuf.length, 8); // size of image data
  dir.writeUInt32LE(6 + 16, 12); // offset of image data

  return Buffer.concat([header, dir, pngBuf]);
}

async function makeCircularBadgePng(squareBuf: Buffer, size: number): Promise<Buffer> {
  const inner = Math.round(size * 0.9);
  const pad = Math.floor((size - inner) / 2);

  // Circular mask for inner portrait
  const circleSvg = Buffer.from(
    `<svg width="${inner}" height="${inner}"><circle cx="${inner / 2}" cy="${inner / 2}" r="${inner / 2}" fill="#fff"/></svg>`,
  );
  const maskedFace = await sharp(squareBuf)
    .resize(inner, inner, { fit: "cover" })
    .composite([{ input: circleSvg, blend: "dest-in" }])
    .png()
    .toBuffer();

  // Outer civic green badge ring (#0f3d2e)
  const bgSvg = Buffer.from(
    `<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#0f3d2e"/></svg>`,
  );

  return sharp(bgSvg)
    .composite([{ input: maskedFace, top: pad, left: pad }])
    .png()
    .toBuffer();
}

async function main() {
  const meta = await sharp(SRC).metadata();
  const w = meta.width ?? 576;
  const h = meta.height ?? 1024;
  const side = Math.min(w, h);
  // Frame head & shoulders cleanly around upper-middle portrait region
  const top = Math.max(0, Math.min(h - side, Math.round(h * 0.145)));
  const left = Math.max(0, Math.floor((w - side) / 2));

  const croppedSquare = await sharp(SRC)
    .extract({ left, top, width: side, height: side })
    .toBuffer();

  // 1. public/logo.png (256x256 square for header avatar & OG preview)
  await sharp(croppedSquare)
    .resize(256, 256)
    .png({ quality: 92 })
    .toFile(path.join("public", "logo.png"));

  // 2. src/app/apple-icon.png (180x180 square for iOS home screen)
  await sharp(croppedSquare)
    .resize(180, 180)
    .png({ quality: 92 })
    .toFile(path.join("src", "app", "apple-icon.png"));

  // 3. src/app/icon.png (64x64 circular civic-ringed favicon for sharp browser tabs)
  const icon64 = await makeCircularBadgePng(croppedSquare, 64);
  fs.writeFileSync(path.join("src", "app", "icon.png"), icon64);

  // 4. public/favicon.ico (32x32 circular ICO, removing default Vercel src/app/favicon.ico)
  const icon32 = await makeCircularBadgePng(croppedSquare, 32);
  const ico = pngToIco(icon32, 32);
  fs.writeFileSync(path.join("public", "favicon.ico"), ico);

  const defaultAppIco = path.join("src", "app", "favicon.ico");
  if (fs.existsSync(defaultAppIco)) {
    fs.unlinkSync(defaultAppIco);
  }

  console.log("✔ Generated public/logo.png, src/app/icon.png, src/app/apple-icon.png, public/favicon.ico");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
