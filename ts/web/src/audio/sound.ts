/**
 * Sound effects, synthesized with the Web Audio API (there are no audio files). Each theme
 * has its own pack: resin tiles on a wooden table for the 3D theme, soft paper taps for
 * minimal, glassy synth blips for midnight. Every sound is randomized slightly in pitch and
 * level, so repeated drops sound like real tiles rather than one sample
 */

export type SoundName =
  /** A tile lifted off the table */
  | "pick"
  /** A tile set down on a cell */
  | "place"
  /** A tile sliding back to the rack */
  | "slide"
  /** A letter typed or tapped */
  | "key"
  /** A letter deleted */
  | "unkey"
  /** A play accepted; `count` tiles, `points` scored */
  | "play"
  /** A play rejected */
  | "error"
  /** Choices offered */
  | "choice"
  /** Another player's turn */
  | "turn"
  /** Tiles shuffled */
  | "shuffle"
  /** The game is over */
  | "over";

export type Pack = "tabletop" | "minimal" | "midnight";

export type SoundOpts = { count?: number; points?: number };

const MUTE_KEY = "motli.muted";

function readMuted() {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

/** Slight random variation, so repeats don't sound mechanical */
const vary = (value: number, amount = 0.06) =>
  value * (1 + (Math.random() * 2 - 1) * amount);

/** A pentatonic scale, for chimes that always sound pleasant together */
const PENTATONIC = [0, 2, 4, 7, 9];
const note = (base: number, step: number) =>
  base *
  2 **
    ((PENTATONIC[step % PENTATONIC.length] +
      12 * Math.floor(step / PENTATONIC.length)) /
      12);

export class SoundEngine {
  muted = readMuted();
  pack: Pack = "minimal";
  private ctx?: AudioContext;
  private out?: GainNode;
  private echo?: AudioNode;
  private noise?: AudioBuffer;

  setMuted(muted: boolean) {
    this.muted = muted;
    try {
      localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
    } catch {
      // not remembered, which is fine
    }
  }

  /**
   * Browsers only allow audio after the player interacts, so the context is made (or
   * resumed) on the first sound after a key press or click
   */
  private context(): AudioContext | undefined {
    if (this.ctx == null) {
      const Ctx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (Ctx == null) {
        return undefined;
      }
      const ctx = new Ctx();
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.ratio.value = 4;
      compressor.connect(ctx.destination);
      const out = ctx.createGain();
      out.gain.value = 0.7;
      out.connect(compressor);
      // a short echo, used by the midnight pack for a sense of space
      const delay = ctx.createDelay(1);
      delay.delayTime.value = 0.16;
      const feedback = ctx.createGain();
      feedback.gain.value = 0.32;
      const wet = ctx.createGain();
      wet.gain.value = 0.35;
      delay.connect(feedback).connect(delay);
      delay.connect(wet).connect(out);
      const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      Object.assign(this, { ctx, out, echo: delay, noise });
    }
    if (this.ctx?.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  play(name: SoundName, opts: SoundOpts = {}) {
    if (this.muted) {
      return;
    }
    const ctx = this.context();
    if (ctx == null) {
      return;
    }
    const t = ctx.currentTime + 0.005;
    PACKS[this.pack](this.voices(ctx), name, t, opts);
  }

  private voices(ctx: AudioContext): Voices {
    const out = this.out!;
    const echo = this.echo!;
    const noise = this.noise!;
    const envelope = (
      t: number,
      gain: number,
      attack: number,
      decay: number,
    ) => {
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
      return g;
    };
    const send = (node: AudioNode, wet: boolean) => {
      node.connect(out);
      if (wet) {
        node.connect(echo);
      }
    };
    return {
      /** A burst of filtered noise: the knock of a tile, a tap, a scrape */
      knock: (
        t,
        { freq, q = 2, decay, gain, type = "bandpass", wet = false },
      ) => {
        const src = ctx.createBufferSource();
        src.buffer = noise;
        src.playbackRate.value = vary(1, 0.2);
        const filter = ctx.createBiquadFilter();
        filter.type = type;
        filter.frequency.value = vary(freq);
        filter.Q.value = q;
        const g = envelope(t, vary(gain, 0.15), 0.002, decay);
        src.connect(filter).connect(g);
        send(g, wet);
        src.start(t, Math.random() * 0.5, decay + 0.05);
      },
      /** A pitched sound, optionally gliding: thumps, chimes, blips */
      tone: (
        t,
        { freq, to, type = "sine", attack = 0.004, decay, gain, wet = false },
      ) => {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.setValueAtTime(vary(freq, 0.02), t);
        if (to) {
          osc.frequency.exponentialRampToValueAtTime(to, t + attack + decay);
        }
        const g = envelope(t, vary(gain, 0.1), attack, decay);
        osc.connect(g);
        send(g, wet);
        osc.start(t);
        osc.stop(t + attack + decay + 0.05);
      },
      /** Noise swept through a filter: a tile sliding on felt or wood */
      sweep: (t, { from, to, decay, gain }) => {
        const src = ctx.createBufferSource();
        src.buffer = noise;
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(from, t);
        filter.frequency.exponentialRampToValueAtTime(to, t + decay);
        const g = envelope(t, gain, 0.03, decay);
        src.connect(filter).connect(g);
        send(g, false);
        src.start(t, Math.random() * 0.5, decay + 0.1);
      },
    };
  }
}

type Voices = {
  knock: (
    t: number,
    o: {
      freq: number;
      q?: number;
      decay: number;
      gain: number;
      type?: BiquadFilterType;
      wet?: boolean;
    },
  ) => void;
  tone: (
    t: number,
    o: {
      freq: number;
      to?: number;
      type?: OscillatorType;
      attack?: number;
      decay: number;
      gain: number;
      wet?: boolean;
    },
  ) => void;
  sweep: (
    t: number,
    o: { from: number; to: number; decay: number; gain: number },
  ) => void;
};

type PackFn = (v: Voices, name: SoundName, t: number, o: SoundOpts) => void;

/** Resin tiles on a wooden table: woody knocks with body, and a small bounce */
const tabletop: PackFn = (v, name, t, o) => {
  const clack = (at: number, level = 1) => {
    v.knock(at, { freq: 2100, q: 3.5, decay: 0.045, gain: 0.55 * level });
    v.knock(at, { freq: 5200, q: 1.2, decay: 0.012, gain: 0.25 * level });
    v.tone(at, { freq: 190, to: 120, decay: 0.07, gain: 0.35 * level });
  };
  switch (name) {
    case "pick":
      v.knock(t, { freq: 3400, q: 2, decay: 0.02, gain: 0.18 });
      v.tone(t, { freq: 420, to: 300, decay: 0.03, gain: 0.08 });
      return;
    case "place":
      clack(t);
      // the tile settling: a quieter second knock just after
      clack(t + vary(0.045, 0.2), 0.28);
      return;
    case "slide":
      v.sweep(t, { from: 1400, to: 300, decay: 0.22, gain: 0.12 });
      clack(t + 0.2, 0.3);
      return;
    case "key":
      clack(t, 0.45);
      return;
    case "unkey":
      v.knock(t, { freq: 1300, q: 3, decay: 0.035, gain: 0.25 });
      return;
    case "play": {
      const count = Math.max(1, Math.min(o.count ?? 3, 10));
      for (let i = 0; i < count; i++) {
        clack(t + i * 0.065, 0.7);
      }
      const end = t + count * 0.065 + 0.03;
      const steps = Math.min(3 + Math.floor((o.points ?? 0) / 10), 6);
      for (let i = 0; i < steps; i++) {
        v.tone(end + i * 0.07, {
          freq: note(523, i + 2),
          decay: 0.6,
          gain: 0.12,
        });
        v.tone(end + i * 0.07, {
          freq: note(523, i + 2) * 2.01,
          decay: 0.25,
          gain: 0.04,
        });
      }
      return;
    }
    case "error":
      v.tone(t, {
        freq: 150,
        to: 95,
        type: "triangle",
        decay: 0.22,
        gain: 0.32,
      });
      v.knock(t, { freq: 700, q: 1, decay: 0.08, gain: 0.25 });
      return;
    case "choice":
      v.tone(t, { freq: 587, decay: 0.3, gain: 0.12 });
      v.tone(t + 0.11, { freq: 880, decay: 0.4, gain: 0.12 });
      return;
    case "turn":
      v.tone(t, { freq: 784, decay: 0.9, gain: 0.1 });
      v.tone(t, { freq: 1568, decay: 0.4, gain: 0.03 });
      return;
    case "shuffle":
      for (let i = 0; i < 9; i++) {
        clack(t + i * 0.035 + Math.random() * 0.02, 0.25 + Math.random() * 0.3);
      }
      return;
    case "over":
      [0, 2, 4, 5, 7].forEach((step, i) =>
        v.tone(t + i * 0.12, { freq: note(392, step), decay: 0.9, gain: 0.13 }),
      );
      return;
  }
};

/** Soft paper taps and marimba-like notes */
const minimal: PackFn = (v, name, t, o) => {
  const tap = (at: number, level = 1) => {
    v.tone(at, { freq: 1050, to: 700, decay: 0.035, gain: 0.18 * level });
    v.knock(at, {
      freq: 6000,
      q: 0.8,
      decay: 0.01,
      gain: 0.08 * level,
      type: "highpass",
    });
  };
  switch (name) {
    case "pick":
      v.knock(t, { freq: 4500, q: 1, decay: 0.015, gain: 0.07 });
      return;
    case "place":
      tap(t);
      return;
    case "slide":
      v.sweep(t, { from: 3000, to: 900, decay: 0.15, gain: 0.05 });
      return;
    case "key":
      tap(t, 0.6);
      return;
    case "unkey":
      v.tone(t, { freq: 600, to: 450, decay: 0.03, gain: 0.1 });
      return;
    case "play": {
      const count = Math.max(2, Math.min(o.count ?? 3, 8));
      for (let i = 0; i < count; i++) {
        v.tone(t + i * 0.06, { freq: note(660, i), decay: 0.18, gain: 0.12 });
      }
      return;
    }
    case "error":
      v.tone(t, { freq: 260, decay: 0.07, gain: 0.14 });
      v.tone(t + 0.09, { freq: 220, decay: 0.1, gain: 0.14 });
      return;
    case "choice":
      v.tone(t, { freq: 880, decay: 0.15, gain: 0.1 });
      v.tone(t + 0.08, { freq: 1175, decay: 0.2, gain: 0.1 });
      return;
    case "turn":
      v.tone(t, { freq: 988, decay: 0.4, gain: 0.08 });
      return;
    case "shuffle":
      for (let i = 0; i < 6; i++) {
        tap(t + i * 0.04, 0.35);
      }
      return;
    case "over":
      [0, 2, 4, 7].forEach((step, i) =>
        v.tone(t + i * 0.1, { freq: note(523, step), decay: 0.5, gain: 0.11 }),
      );
      return;
  }
};

/** Glassy synth blips with an echo */
const midnight: PackFn = (v, name, t, o) => {
  const blip = (at: number, freq: number, level = 1) => {
    v.tone(at, {
      freq,
      type: "triangle",
      decay: 0.09,
      gain: 0.14 * level,
      wet: true,
    });
    v.tone(at, { freq: freq * 2, decay: 0.04, gain: 0.05 * level, wet: true });
  };
  switch (name) {
    case "pick":
      v.tone(t, { freq: 660, to: 990, decay: 0.06, gain: 0.07, wet: true });
      return;
    case "place":
      blip(t, vary(440, 0.03));
      v.tone(t, { freq: 110, to: 70, decay: 0.08, gain: 0.18 });
      return;
    case "slide":
      v.tone(t, { freq: 880, to: 330, decay: 0.18, gain: 0.06, wet: true });
      return;
    case "key":
      blip(t, vary(880, 0.04), 0.6);
      return;
    case "unkey":
      blip(t, 330, 0.5);
      return;
    case "play": {
      const count = Math.max(3, Math.min(o.count ?? 3, 8));
      for (let i = 0; i < count; i++) {
        blip(t + i * 0.07, note(440, i + 3));
      }
      return;
    }
    case "error":
      v.tone(t, { freq: 98, type: "sawtooth", decay: 0.25, gain: 0.08 });
      v.tone(t, { freq: 104, type: "sawtooth", decay: 0.25, gain: 0.08 });
      return;
    case "choice":
      blip(t, 660);
      blip(t + 0.1, 990);
      return;
    case "turn":
      blip(t, 1320, 0.7);
      return;
    case "shuffle":
      for (let i = 0; i < 7; i++) {
        blip(t + i * 0.035, note(660, Math.floor(Math.random() * 8)), 0.35);
      }
      return;
    case "over":
      [0, 4, 7, 9, 12].forEach((step, i) =>
        blip(t + i * 0.13, note(330, step), 1.2),
      );
      return;
  }
};

const PACKS: Record<Pack, PackFn> = { tabletop, minimal, midnight };

export const sound = new SoundEngine();
