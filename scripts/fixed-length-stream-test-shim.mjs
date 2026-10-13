// Node stand-in for the Workers length-enforcing stream; runtime is tested separately.
globalThis.FixedLengthStream = class extends TransformStream {
  constructor(expected) { let actual = 0; super({
    transform(bytes, controller) { actual += bytes.length; if (actual > expected) throw new Error('Length exceeded'); controller.enqueue(bytes); },
    flush() { if (actual !== expected) throw new Error('Length mismatch'); },
  }); }
};
