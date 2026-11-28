import fs from 'node:fs';
import * as ort from 'onnxruntime-node';
import { ensureModel } from '../server/services/modelManager.js';

async function main(): Promise<void> {
  let lastLogged = -1;
  const modelPath = await ensureModel((progress, message) => {
    if (progress === 100 || progress - lastLogged >= 10 || lastLogged === -1) {
      lastLogged = progress;
      console.log(`[setup:model] ${String(progress).padStart(3, ' ')}% - ${message}`);
    }
  });

  const stat = fs.statSync(modelPath);
  console.log(`[setup:model] Model path: ${modelPath}`);
  console.log(`[setup:model] File size: ${(stat.size / (1024 * 1024)).toFixed(2)} MB (${stat.size} bytes)`);

  console.log('[setup:model] Loading ONNX InferenceSession...');
  const session = await ort.InferenceSession.create(modelPath, {
    executionProviders: ['cpu'],
  });

  console.log('[setup:model] Input names:', session.inputNames);
  console.log('[setup:model] Output names:', session.outputNames);
  console.log('[setup:model] Input metadata:', JSON.stringify(session.inputMetadata, null, 2));
  console.log('[setup:model] Output metadata:', JSON.stringify(session.outputMetadata, null, 2));

  await session.release();
  console.log('[setup:model] Verification complete.');
}

main().catch((err) => {
  console.error('[setup:model] Failed:', err);
  process.exit(1);
});
