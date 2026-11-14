import { CanvasTexture, RepeatWrapping, SRGBColorSpace, Texture } from "three";

const cache = new Map<string, Texture>();

function canvasTexture(
  key: string,
  size: number,
  draw: (g: CanvasRenderingContext2D) => void,
) {
  const cached = cache.get(key);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  draw(canvas.getContext("2d")!);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  cache.set(key, texture);
  return texture;
}

/** Fonts load asynchronously; textures drawn before then are redrawn after */
export function clearTextures() {
  for (const texture of cache.values()) texture.dispose();
  cache.clear();
}

const FACE =
  '"Bricolage Grotesque", "Atkinson Hyperlegible", system-ui, sans-serif';

/** The engraved face of a tile: its letter, and its points in the corner */
export function letterTexture(letter: string, score: number, ink: string) {
  return canvasTexture(`letter:${letter}:${score}:${ink}`, 256, (g) => {
    g.fillStyle = ink;
    g.textAlign = "center";
    g.textBaseline = "middle";
    const text = letter.toUpperCase();
    g.font = `700 ${text.length > 1 ? 110 : 158}px ${FACE}`;
    g.fillText(text, 124, 138);
    if (score > 0) {
      g.font = `700 56px ${FACE}`;
      g.textAlign = "right";
      g.fillText(`${score}`, 226, 210);
    }
  });
}

/** Small text printed on the table: premium squares, coordinates, names */
export function labelTexture(text: string, ink: string, weight = 700) {
  return canvasTexture(`label:${text}:${ink}:${weight}`, 128, (g) => {
    g.fillStyle = ink;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `${weight} ${text.length > 2 ? 40 : 56}px ${FACE}`;
    g.fillText(text, 64, 68);
  });
}

/** A wide label, for names */
export function nameTexture(text: string, ink: string) {
  const key = `name:${text}:${ink}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 96;
  const g = canvas.getContext("2d")!;
  g.fillStyle = ink;
  g.textBaseline = "middle";
  g.font = `700 56px ${FACE}`;
  g.fillText(text, 8, 52);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  cache.set(key, texture);
  return texture;
}

/** Wood grain, drawn procedurally: streaks of darker and lighter grain */
export function woodTexture(base: string, dark: string, seed = 1) {
  return canvasTexture(`wood:${base}:${dark}:${seed}`, 512, (g) => {
    let r = seed * 9301;
    const rand = () => (r = (r * 9301 + 49297) % 233280) / 233280;
    g.fillStyle = base;
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 90; i++) {
      const y = rand() * 512;
      g.strokeStyle = dark;
      g.globalAlpha = 0.04 + rand() * 0.12;
      g.lineWidth = 1 + rand() * 5;
      g.beginPath();
      g.moveTo(0, y);
      for (let x = 0; x <= 512; x += 32) {
        g.lineTo(
          x,
          y + Math.sin(x / (40 + rand() * 60) + i) * (2 + rand() * 6),
        );
      }
      g.stroke();
    }
    g.globalAlpha = 1;
  });
}

/** Fine noise, for the felt of the table */
export function feltTexture(base: string) {
  const texture = canvasTexture(`felt:${base}`, 256, (g) => {
    g.fillStyle = base;
    g.fillRect(0, 0, 256, 256);
    const data = g.getImageData(0, 0, 256, 256);
    for (let i = 0; i < data.data.length; i += 4) {
      const n = (Math.random() - 0.5) * 18;
      data.data[i] += n;
      data.data[i + 1] += n;
      data.data[i + 2] += n;
    }
    g.putImageData(data, 0, 0);
  });
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(12, 12);
  return texture;
}

/**
 * A tile drawn as a card, for billboards that always face the camera: a rounded square
 * with an edge to give it some thickness, and its letter and points
 */
export function cardTexture(
  letter: string,
  score: number,
  colors: { bg: string; ink: string; edge: string },
) {
  return canvasTexture(
    `card:${letter}:${score}:${colors.bg}:${colors.ink}:${colors.edge}`,
    256,
    (g) => {
      const round = (y: number, h: number) => {
        g.beginPath();
        g.roundRect(8, y, 240, h, 34);
      };
      // the edge, peeking out below the face
      g.fillStyle = colors.edge;
      round(14, 236);
      g.fill();
      g.fillStyle = colors.bg;
      round(8, 228);
      g.fill();
      g.fillStyle = colors.ink;
      g.textAlign = "center";
      g.textBaseline = "middle";
      const text = letter.toUpperCase();
      g.font = `700 ${text.length > 1 ? 104 : 150}px ${FACE}`;
      g.fillText(text, 124, 130);
      if (score > 0) {
        g.font = `700 52px ${FACE}`;
        g.textAlign = "right";
        g.fillText(`${score}`, 222, 200);
      }
    },
  );
}
