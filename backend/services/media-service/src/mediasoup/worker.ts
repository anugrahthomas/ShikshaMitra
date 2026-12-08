import { createWorker, types as ms } from "mediasoup";
import { config } from "../config.js";
import { logger } from "../logger.js";

/**
 * Owns the mediasoup worker pool. Rooms are assigned round-robin
 * so CPU load spreads across cores.
 */
export class WorkerManager {
  private workers: ms.Worker[] = [];
  private cursor = 0;

  async init(): Promise<void> {
    const count = Math.max(1, config.mediasoup.workerCount);
    for (let i = 0; i < count; i++) {
      const worker = await createWorker({
        rtcMinPort: config.mediasoup.rtcMinPort,
        rtcMaxPort: config.mediasoup.rtcMaxPort,
      });
      worker.on("died", () => {
        logger.error(`mediasoup worker died (pid ${worker.pid}) — rooms on it are lost`);
      });
      this.workers.push(worker);
      logger.info(`worker #${i} ready (pid ${worker.pid})`);
    }
  }

  get count(): number {
    return this.workers.length;
  }

  next(): ms.Worker {
    if (this.workers.length === 0) throw new Error("no mediasoup workers available");
    const worker = this.workers[this.cursor % this.workers.length];
    this.cursor += 1;
    return worker;
  }

  async closeAll(): Promise<void> {
    await Promise.all(this.workers.map((w) => w.close()));
    this.workers = [];
  }
}
