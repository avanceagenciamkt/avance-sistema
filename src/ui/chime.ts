"use client";

/** Campainha da loja, gerada pelo navegador (sem arquivo de áudio). */
let ctx: AudioContext | undefined;
let last = 0;

/** Navegadores só liberam som depois de um toque na página: chamar no primeiro toque. */
export function unlockChime() {
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
}

export function playChime() {
  // O aviso e a atualização da tela podem chegar juntos: toca uma vez só.
  if (!ctx || ctx.state !== "running" || Date.now() - last < 8000) return false;
  last = Date.now();
  const t0 = ctx.currentTime + 0.05;
  // "Din-don" três vezes, para ser ouvido numa cozinha.
  for (let i = 0; i < 3; i++) {
    note(ctx, 1046.5, t0 + i * 1.1);
    note(ctx, 784, t0 + i * 1.1 + 0.28);
  }
  return true;
}

function note(audio: AudioContext, hz: number, at: number) {
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = "triangle";
  osc.frequency.value = hz;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(0.8, at + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.7);
  osc.connect(gain).connect(audio.destination);
  osc.start(at);
  osc.stop(at + 0.75);
}
