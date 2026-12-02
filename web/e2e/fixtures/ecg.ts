/**
 * A synthetic single-lead ECG for the upload flow, so the browser suite needs no
 * patient recording. The rhythm is 60 bpm with a P-QRS-T shape and a little
 * baseline wander; `seed` shifts the phase so two uploads are not byte-identical.
 * The service needs at least 10 s of signal and at least one detected QRS complex.
 */
export function syntheticEcgCsv(seed = 0): string {
  const fs = 360;
  const seconds = 20;
  const gauss = (phase: number, centre: number, width: number) =>
    Math.exp(-((phase - centre) ** 2) / (2 * width ** 2));

  const rows: string[] = [];
  for (let index = 0; index < fs * seconds; index += 1) {
    const t = index / fs;
    const phase = (((t + 0.37 + seed * 0.11) % 1) + 1) % 1;
    const value =
      0.12 * gauss(phase, 0.18, 0.022) + // P wave
      1.2 * gauss(phase, 0.0, 0.011) - // R wave
      0.32 * gauss(phase, 0.03, 0.014) + // S wave
      0.28 * gauss(phase, 0.26, 0.055) + // T wave
      0.004 * Math.sin(2 * Math.PI * 37.3 * t) +
      0.003 * Math.sin(2 * Math.PI * 11.7 * t + seed);
    rows.push(value.toFixed(4));
  }
  return rows.join("\n");
}

/** The payload for Playwright's `setInputFiles`, which needs no temporary file. */
export function syntheticEcgFile(seed = 0) {
  return {
    name: `synthetic-${seed}.csv`,
    mimeType: "text/csv",
    buffer: Buffer.from(syntheticEcgCsv(seed), "utf8"),
  };
}
