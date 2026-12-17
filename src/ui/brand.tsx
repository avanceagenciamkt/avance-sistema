import { useId } from "react";
import { cn } from "@/lib/cn";

/*
 * Marca AVANCE conforme o brandbook (versão para fundo claro):
 * - Símbolo: quadrado de cantos arredondados em Ameixa (#2B2342 → #17131F), contorno #5F5090,
 *   foguete em traço Lavanda #B18CFF.
 * - Logotipo: AVANCE em Inter Regular, caixa alta, degradê #9A5CFF → #6B00E0 (versão para fundo claro).
 * - Tamanhos mínimos: horizontal 120 px de largura; símbolo 24 px.
 * Os desenhos são os do brandbook; não redesenhar nem trocar cores.
 */

const ROCKET = [
  "M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z",
  "m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z",
  "M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0",
  "M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5",
];

const WORDMARK =
  "M520.67 337L497 337L560.40 162.39L586.18 162.39L650.40 337L626.96 337L589.93 233.41Q586.53 223.80 582.02 209.44Q577.51 195.09 571.06 172.82L571.06 172.82L575.28 172.82Q568.95 195.32 564.32 209.91Q559.70 224.50 556.65 233.41L556.65 233.41L520.67 337ZM618.52 288.25L528.88 288.25L528.88 268.80L618.52 268.80L618.52 288.25ZM743.00 337L717.34 337L653.12 162.39L676.55 162.39L713.47 265.98Q716.63 274.89 721.38 289.77Q726.13 304.66 732.45 326.45L732.45 326.45L728.12 326.45Q734.45 304.07 739.13 289.48Q743.82 274.89 746.87 265.98L746.87 265.98L782.84 162.39L806.52 162.39L743.00 337ZM832.91 337L809.23 337L872.63 162.39L898.41 162.39L962.63 337L939.20 337L902.16 233.41Q898.77 223.80 894.25 209.44Q889.74 195.09 883.30 172.82L883.30 172.82L887.52 172.82Q881.19 195.32 876.56 209.91Q871.93 224.50 868.88 233.41L868.88 233.41L832.91 337ZM930.76 288.25L841.11 288.25L841.11 268.80L930.76 268.80L930.76 288.25ZM1002.73 337L980.35 337L980.35 162.39L1006.60 162.39L1077.62 274.07Q1080.43 278.41 1084.41 285.20Q1088.40 292 1093.03 300.55Q1097.66 309.11 1102.11 318.84L1102.11 318.84L1098.95 318.84Q1097.89 308.76 1097.42 299.56Q1096.95 290.36 1096.84 282.63Q1096.72 274.89 1096.72 269.50L1096.72 269.50L1096.72 162.39L1118.98 162.39L1118.98 337L1092.50 337L1029.22 237.63Q1024.88 230.71 1020.49 223.39Q1016.09 216.06 1010.47 206.04Q1004.84 196.02 996.52 181.26L996.52 181.26L1000.63 181.26Q1001.21 194.27 1001.68 205.28Q1002.15 216.30 1002.44 224.50Q1002.73 232.70 1002.73 237.39L1002.73 237.39L1002.73 337ZM1222.37 339.34L1222.37 339.34Q1199.98 339.34 1182.46 328.50Q1164.95 317.66 1154.93 297.57Q1144.91 277.47 1144.91 249.81L1144.91 249.81Q1144.91 222.04 1154.93 201.94Q1164.95 181.84 1182.46 170.95Q1199.98 160.05 1222.37 160.05L1222.37 160.05Q1235.61 160.05 1247.39 163.91Q1259.16 167.78 1268.54 175.22Q1277.91 182.66 1284.18 193.27Q1290.45 203.88 1292.80 217.35L1292.80 217.35L1270.53 217.35Q1268.66 208.33 1264.14 201.53Q1259.63 194.73 1253.13 190.05Q1246.63 185.36 1238.77 183.02Q1230.92 180.67 1222.37 180.67L1222.37 180.67Q1206.66 180.67 1194.01 188.64Q1181.35 196.61 1173.97 212.02Q1166.59 227.43 1166.59 249.81L1166.59 249.81Q1166.59 272.08 1174.03 287.49Q1181.47 302.90 1194.13 310.81Q1206.78 318.72 1222.37 318.72L1222.37 318.72Q1230.92 318.72 1238.77 316.32Q1246.63 313.91 1253.13 309.29Q1259.63 304.66 1264.14 297.80Q1268.66 290.95 1270.53 282.04L1270.53 282.04L1292.80 282.04Q1290.57 295.40 1284.30 305.95Q1278.03 316.49 1268.66 323.99Q1259.28 331.49 1247.50 335.42Q1235.73 339.34 1222.37 339.34ZM1425.01 337L1317.55 337L1317.55 162.39L1423.95 162.39L1423.95 182.08L1339.81 182.08L1339.81 239.03L1418.21 239.03L1418.21 258.72L1339.81 258.72L1339.81 317.31L1425.01 317.31L1425.01 337Z";

/** Desenho do símbolo em coordenadas 0–306 (o quadrado do brandbook). */
function Symbol({ id }: { id: string }) {
  return (
    <>
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2B2342" />
          <stop offset="1" stopColor="#17131F" />
        </linearGradient>
      </defs>
      <rect x="1.5" y="1.5" width="303" height="303" rx="70" fill={`url(#${id}-bg)`} stroke="#5F5090" strokeWidth="3" />
      <g
        transform="translate(66 66) scale(7.8)"
        fill="none"
        stroke="#B18CFF"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {ROCKET.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
    </>
  );
}

/** Só o símbolo (foguete). Mínimo de 24 px. */
export function AvanceSymbol({ className, title }: { className?: string; title?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg
      viewBox="0 0 306 306"
      className={cn("size-6 shrink-0", className)}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <Symbol id={id} />
    </svg>
  );
}

/** Símbolo + logotipo, versão horizontal para fundo claro. Mínimo de 120 px de largura. */
export function AvanceLogo({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="164 125 1262 248" className={cn("h-6 w-auto shrink-0", className)} role="img" aria-label="AVANCE">
      <defs>
        <linearGradient id={`${id}-wm`} gradientUnits="userSpaceOnUse" x1="497" y1="0" x2="1425.8" y2="0">
          <stop offset="0" stopColor="#9A5CFF" />
          <stop offset="1" stopColor="#6B00E0" />
        </linearGradient>
      </defs>
      <g transform="translate(164 125) scale(0.81046)">
        <Symbol id={id} />
      </g>
      <path d={WORDMARK} fill={`url(#${id}-wm)`} />
    </svg>
  );
}

/** Marca do produto nas telas de entrada: logo AVANCE + "Sistema". */
export function Brand({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <AvanceLogo className="h-7" />
      <span className="text-[15px] text-text-2">Sistema</span>
    </span>
  );
}

/** Assinatura no pé das páginas. Discreta: o protagonista é a loja do cliente. */
export function AvanceSignature({ className }: { className?: string }) {
  return (
    <p className={cn("inline-flex items-center gap-2 text-[13px] text-text-3", className)}>
      <span>Um sistema</span>
      <AvanceLogo className="h-6" />
    </p>
  );
}
