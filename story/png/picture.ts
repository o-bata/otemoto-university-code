export const width = 8;
export const height = 8;
type Color = [number, number, number];

export function makePicture(colorAt: (x: number, y: number) => Color): Buffer {
  const rgb = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      rgb.set(colorAt(x, y), (y * width + x) * 3);
    }
  }
  return rgb;
}

export function drawPicture(rgb: Buffer): void {
  console.log("## は黒、.. は白、++ はほかの色");
  for (let y = 0; y < height; y++) {
    let row = "";
    for (let x = 0; x < width; x++) {
      const offset = (y * width + x) * 3;
      const color = rgb.readUIntBE(offset, 3);
      row += color === 0 ? "##" : color === 0xffffff ? ".." : "++";
    }
    console.log(row);
  }
}
