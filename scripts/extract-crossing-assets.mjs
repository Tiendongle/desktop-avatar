import fs from 'node:fs';
import path from 'node:path';

const sourceHtmlPath =
  'C:/Users/Tienshi/.gemini/antigravity/brain/e67370b4-1a00-4604-8a62-97ec70d7b7e6/.user_uploaded/media_1796872394826_1e856f56.html';
const rootDir = path.resolve(import.meta.dirname, '..');
const outLayersDir = path.join(rootDir, 'assets', 'scenes', 'river-crossing', 'layers');

const layerFileNames = [
  'base.png',
  'water_tex.png',
  'water_mask.png',
  'rear_railing.png',
  'bridge_deck.png',
  'front_railing.png',
  'foreground.png',
];

const html = fs.readFileSync(sourceHtmlPath, 'utf8');
const lines = html.split(/\r?\n/);
const sceneLine = lines[30];
if (!sceneLine) {
  throw new Error(`Expected line 31 in ${sourceHtmlPath} to contain embedded layer PNGs`);
}

const matches = [...sceneLine.matchAll(/data:image\/png;base64,([^']+)/g)];
if (matches.length !== layerFileNames.length) {
  throw new Error(`Expected ${layerFileNames.length} embedded PNGs on line 31, found ${matches.length}`);
}

fs.mkdirSync(outLayersDir, { recursive: true });

matches.forEach((match, index) => {
  const fileName = layerFileNames[index];
  const buffer = Buffer.from(match[1], 'base64');
  const outPath = path.join(outLayersDir, fileName);
  fs.writeFileSync(outPath, buffer);
  console.log(`Extracted ${fileName} (${buffer.length} bytes) -> ${outPath}`);
});
