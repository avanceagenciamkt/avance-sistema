"use client";

import { useState, useTransition } from "react";
import { savePlatformSettingsAction } from "@/app/actions/lojas";
import { Button } from "@/ui/button";
import { TextField } from "@/ui/field";
import { Alert } from "@/ui/surface";

type Values = { pixKey: string; pixName: string; whatsapp: string };

export function ReceivingForm({ initial }: { initial: Values }) {
  const [v, setV] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const [pending, start] = useTransition();
  const field = (name: keyof Values) => ({
    value: v[name],
    onChange: (e: { target: { value: string } }) => {
      setMsg(undefined);
      setV({ ...v, [name]: e.target.value });
    },
  });
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await savePlatformSettingsAction(v);
          setMsg(r.ok ? { ok: true, text: "Salvo." } : { ok: false, text: r.error });
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField label="Chave Pix" maxLength={120} autoComplete="off" {...field("pixKey")} />
        <TextField label="Nome de quem recebe" maxLength={80} autoComplete="off" hint="Como aparece no banco." {...field("pixName")} />
        <TextField label="WhatsApp da AVANCE" type="tel" placeholder="(11) 90000-0000" autoComplete="off" {...field("whatsapp")} />
      </div>
      {msg ? <Alert tone={msg.ok ? "success" : "danger"}>{msg.text}</Alert> : null}
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Salvando…" : "Salvar"}
        </Button>
      </div>
    </form>
  );
}
