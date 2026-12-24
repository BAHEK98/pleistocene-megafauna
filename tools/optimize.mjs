// node optimize.mjs <папка raw> <папка назначения> — meshopt-сжатие (npm i @gltf-transform/{core,functions,extensions} meshoptimizer sharp)
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt, weld, textureCompress, dedup, prune } from '@gltf-transform/functions'; import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp'; import fs from 'fs'; import path from 'path';
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const [src, dst] = process.argv.slice(2);
for (const f of fs.readdirSync(src).filter(f => f.endsWith('.glb'))) {
  const d = await io.read(path.join(src, f)); const tr = [dedup(), prune({ keepAttributes: true }), weld()];
  if (d.getRoot().listTextures().length) tr.push(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [2048, 2048], quality: 82 }));
  tr.push(meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizeGeneric: 12, quantizePosition: 14 }));
  await d.transform(...tr); await io.write(path.join(dst, f), d); console.log(f, (fs.statSync(path.join(dst, f)).size / 1024 | 0) + 'K');
}
