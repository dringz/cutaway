export const FRAME_WIDTH = 48;
export const FRAME_HEIGHT = 27;
const FRAME_BYTES = FRAME_WIDTH * FRAME_HEIGHT * 3;
const WINDOW = 100;
const STRIDE = 50;
const CONTEXT = 25;

// Keep only the input frames needed by the next model window. Absolute frame
// indices select both context and output even when the final window is partial.
export class FrameWindows {
  readonly predictions: number[] = [];
  private frames: Uint8Array[] = [];
  private start = 0;
  private count = 0;
  private readonly pixels = new Float32Array(WINDOW * FRAME_BYTES);

  constructor(private readonly infer: (window: Float32Array) => Promise<Float32Array>) {}

  async append(frame: Uint8Array) {
    this.frames.push(frame);
    this.count++;
    if (this.count >= this.predictions.length + STRIDE + CONTEXT) await this.run();
  }

  async finish() {
    while (this.predictions.length < this.count) await this.run();
  }

  private async run() {
    const next = this.predictions.length;
    for (let i = 0; i < WINDOW; i++) {
      const source = Math.max(0, Math.min(this.count - 1, next - CONTEXT + i));
      this.pixels.set(this.frames[source - this.start], i * FRAME_BYTES);
    }
    const probabilities = await this.infer(this.pixels);
    const kept = Math.min(STRIDE, this.count - next);
    for (let i = 0; i < kept; i++) this.predictions.push(probabilities[i]);
    const keepFrom = Math.max(0, this.predictions.length - CONTEXT);
    this.frames.splice(0, keepFrom - this.start);
    this.start = keepFrom;
  }
}
