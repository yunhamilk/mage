// A "hybrid logical clock": a timestamp for every change that sorts correctly even across
// devices whose clocks disagree a little. Format (fixed width, so plain string comparison works):
//   <milliseconds, base 36, 9 chars><counter, base 36, 4 chars>-<device id>

export class Clock {
  private ms = 0;
  private counter = 0;
  readonly device: string;
  private now: () => number;
  constructor(device: string, now: () => number = Date.now) {
    this.device = device;
    this.now = now;
  }

  /** A new timestamp, later than every one this clock has made or seen. */
  tick(): string {
    const wall = this.now();
    if (wall > this.ms) {
      this.ms = wall;
      this.counter = 0;
    } else this.counter++;
    return format(this.ms, this.counter, this.device);
  }

  /** Remember a timestamp from another device so ours keep sorting after it. */
  observe(stamp: string) {
    const { ms, counter } = parse(stamp);
    if (ms > this.ms || (ms === this.ms && counter > this.counter)) {
      this.ms = ms;
      this.counter = counter;
    }
  }
}

function format(ms: number, counter: number, device: string) {
  return ms.toString(36).padStart(9, "0") + counter.toString(36).padStart(4, "0") + "-" + device;
}

export function parse(stamp: string) {
  return {
    ms: parseInt(stamp.slice(0, 9), 36),
    counter: parseInt(stamp.slice(9, 13), 36),
    device: stamp.slice(14),
  };
}

/** The wall-clock time inside a timestamp, as an ISO string. */
export const stampToIso = (stamp: string) => new Date(parse(stamp).ms).toISOString();

export function newDeviceId() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 10);
}
