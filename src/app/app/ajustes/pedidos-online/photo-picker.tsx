"use client";

import { ImagePlus } from "lucide-react";
import { useRef, useState, useTransition, type ChangeEvent } from "react";
import { setProductPhotoAction } from "@/app/actions/pedidos-online";
import { shrinkImage } from "@/lib/image";

/** Foto do produto: escolheu, está salva. Reduzida no aparelho antes de enviar. */
export function PhotoPicker({ serviceId, name, photoId }: { serviceId: string; name: string; photoId: string | null }) {
  const input = useRef<HTMLInputElement>(null);
  const [current, setCurrent] = useState(photoId);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  function save(read: () => Promise<string | null>) {
    setError(undefined);
    start(async () => {
      let data: string | null;
      try {
        data = await read();
      } catch {
        return setError("Não deu para ler essa foto. Tente outra.");
      }
      const r = await setProductPhotoAction(serviceId, data).catch(() => null);
      if (!r?.ok) return setError(r ? r.error : "Sem conexão. Tente de novo.");
      setCurrent(r.data.photoId);
    });
  }

  function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) save(() => shrinkImage(file, { maxSize: 800, quality: 0.8, photo: true }));
  }

  return (
    <div className="w-24 shrink-0">
      <input ref={input} type="file" accept="image/*" onChange={onFile} className="sr-only" tabIndex={-1} aria-label={`Arquivo da foto de ${name}`} />
      <button
        type="button"
        disabled={pending}
        onClick={() => input.current?.click()}
        aria-label={current ? `Trocar a foto de ${name}` : `Pôr foto em ${name}`}
        className="relative grid size-24 place-items-center overflow-hidden rounded-md border border-dashed border-border-strong bg-surface-2 text-sm text-text-2 hover:border-accent"
      >
        {current ? (
          // eslint-disable-next-line @next/next/no-img-element -- já vem reduzida e em cache
          <img src={`/foto/${current}`} alt="" className="absolute inset-0 size-full object-cover" />
        ) : (
          <span className="flex flex-col items-center gap-1">
            <ImagePlus aria-hidden className="size-5" />
            Pôr foto
          </span>
        )}
        {pending ? <span className="absolute inset-0 grid place-items-center bg-surface/80 font-medium text-text">Salvando…</span> : null}
      </button>
      {current && !pending ? (
        <button type="button" onClick={() => save(async () => null)} className="mt-1 h-8 w-full text-sm text-text-2 hover:text-danger">
          Remover
        </button>
      ) : null}
      {error ? (
        <p role="alert" className="mt-1 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
