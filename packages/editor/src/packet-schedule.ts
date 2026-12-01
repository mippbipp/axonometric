export const travelSeconds = 1.4;

export const hopPauseSeconds = 0.35;

export const loopPauseSeconds = 1.2;

export interface PacketAt {
  readonly hop: number;
  readonly t: number;
}

export interface RunClock {
  readonly clock: number;
  readonly hops: number;
}

const slotSeconds = (hop: number, hops: number) =>
  travelSeconds + (hop === hops - 1 ? loopPauseSeconds : hopPauseSeconds);

const cycleSeconds = (hops: number) =>
  hops * travelSeconds + (hops - 1) * hopPauseSeconds + loopPauseSeconds;

export const packetAt = ({ clock, hops }: RunClock): PacketAt => {
  if (hops <= 0) {
    return { hop: 0, t: 0 };
  }

  const cycle = cycleSeconds(hops);
  let left = ((clock % cycle) + cycle) % cycle;

  for (let hop = 0; hop < hops; hop++) {
    const slot = slotSeconds(hop, hops);

    if (left < slot) {
      return { hop, t: Math.min(1, left / travelSeconds) };
    }

    left -= slot;
  }

  return { hop: hops - 1, t: 1 };
};

export const clockAtHop = ({
  clock,
  hop,
  hops,
}: RunClock & { readonly hop: number }) => {
  const cycle = cycleSeconds(hops);
  const cycleStart = Math.floor(clock / cycle) * cycle;

  let offset = travelSeconds / 2;

  for (let index = 0; index < hop; index++) {
    offset += slotSeconds(index, hops);
  }

  const inThisCycle = cycleStart + offset;

  return inThisCycle > clock ? inThisCycle : inThisCycle + cycle;
};

export const clockAtNextHop = ({ clock, hops }: RunClock) =>
  clockAtHop({
    clock,
    hop: (packetAt({ clock, hops }).hop + 1) % hops,
    hops,
  });
