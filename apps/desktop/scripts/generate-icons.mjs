import path from 'node:path';
import { fileURLToPath } from 'node:url';
let sharp;
try {
  const mod = await import('sharp');
  sharp = mod.default ?? mod;
} catch (error) {
  console.warn('sharp not available; skipping icon generation.');
  process.exit(0);
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '../../');
const input = path.join(root, 'resources/forge-transparent.svg');
const output = path.join(root, 'resources/forge-transparent.png');

await sharp(input)
  .resize(1024, 1024, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png()
  .toFile(output);

console.log(`Generated ${output}`);
