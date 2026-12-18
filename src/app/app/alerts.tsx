"use client";

import { Bell, BellRing, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState, useTransition, type ReactNode } from "react";
import { disableAlertsAction, enableAlertsAction, testAlertAction } from "@/app/actions/avisos";
import type { SubscriptionInput } from "@/server/push";
import { Button, buttonClass } from "@/ui/button";
import { playChime, unlockChime } from "@/ui/chime";
import { Alert } from "@/ui/surface";

/**
 * unsupported: navegador sem avisos · install: iPhone, só depois de pôr na Tela de Início ·
 * denied: a pessoa bloqueou no navegador
 */
type Status = "loading" | "unsupported" | "install" | "denied" | "off" | "on";
type Alerts = { status: Status; pending: boolean; error?: string; enable: () => void; disable: () => void; test: () => void };

const Ctx = createContext<Alerts | null>(null);

const toBytes = (key: string) =>
  Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(key.length / 4) * 4, "=")), (c) => c.charCodeAt(0));

const sameKey = (sub: PushSubscription, key: Uint8Array) => {
  const a = sub.options.applicationServerKey;
  if (!a) return false;
  const b = new Uint8Array(a);
  return b.length === key.length && b.every((v, i) => v === key[i]);
};

async function subscribe(reg: ServiceWorkerRegistration, publicKey: string) {
  const key = toBytes(publicKey);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  return enableAlertsAction(sub.toJSON() as SubscriptionInput);
}

/** Cuida dos avisos deste aparelho em todas as telas: cadastro, som e atualização quando chega algo novo. */
export function AlertsProvider({ publicKey, children }: { publicKey: string; children: ReactNode }) {
  const router = useRouter();
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  useEffect(() => {
    const unlock = () => unlockChime();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type !== "aviso") return;
      playChime();
      router.refresh();
    };
    navigator.serviceWorker?.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      navigator.serviceWorker?.removeEventListener("message", onMessage);
    };
  }, [router]);

  useEffect(() => {
    let live = true;
    async function check(): Promise<Status> {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        return ios && !window.matchMedia("(display-mode: standalone)").matches ? "install" : "unsupported";
      }
      if (Notification.permission === "denied") return "denied";
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (!reg || !sub || Notification.permission !== "granted") return "off";
      // Entrou de novo neste aparelho: religa na sessão atual. Uma vez por aba aberta.
      if (!sessionStorage.getItem("avisos")) {
        const r = await subscribe(reg, publicKey);
        if (!r.ok) return "off";
        sessionStorage.setItem("avisos", "1");
      }
      return "on";
    }
    check()
      .catch((): Status => "off")
      .then((s) => {
        if (live) setStatus(s);
      });
    return () => {
      live = false;
    };
  }, [publicKey]);

  const run = (fn: () => Promise<void>) => {
    setError(undefined);
    start(async () => {
      try {
        await fn();
      } catch {
        setError("Não deu certo neste navegador. Tente de novo ou use o Chrome.");
      }
    });
  };

  const value: Alerts = {
    status,
    pending,
    error,
    enable: () => {
      unlockChime();
      run(async () => {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") return setStatus(permission === "denied" ? "denied" : "off");
        await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
        const r = await subscribe(await navigator.serviceWorker.ready, publicKey);
        if (!r.ok) return setError(r.error);
        sessionStorage.setItem("avisos", "1");
        setStatus("on");
      });
    },
    disable: () =>
      run(async () => {
        const sub = await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription();
        if (sub) {
          const r = await disableAlertsAction(sub.endpoint);
          if (!r.ok) return setError(r.error);
          await sub.unsubscribe();
        }
        setStatus("off");
      }),
    test: () => {
      unlockChime();
      run(async () => {
        const sub = await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription();
        if (!sub) return setStatus("off");
        const r = await testAlertAction(sub.endpoint);
        if (!r.ok) setError(r.error);
      });
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function useAlerts() {
  const v = useContext(Ctx);
  if (!v) throw new Error("AlertsProvider ausente");
  return v;
}

const InstallSteps = () => (
  <ol className="list-decimal space-y-1 pl-5">
    <li>Abra este site no Safari.</li>
    <li>Toque em Compartilhar (o quadrado com a seta para cima).</li>
    <li>Escolha Adicionar à Tela de Início.</li>
    <li>Abra o sistema pelo ícone novo, entre na conta e ligue os avisos aqui.</li>
  </ol>
);

/** Ajuste completo, em Minha conta. */
export function AlertSettings() {
  const { status, pending, error, enable, disable, test } = useAlerts();
  return (
    <div className="flex flex-col gap-4">
      {status === "on" ? (
        <>
          <p className="flex items-center gap-2 font-medium text-success">
            <BellRing aria-hidden className="size-[18px]" />
            Ligados neste aparelho
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={pending} onClick={test}>
              Enviar aviso de teste
            </Button>
            <Button variant="ghost" disabled={pending} onClick={disable}>
              Desligar
            </Button>
          </div>
          <p className="text-sm text-text-2">
            Não ouviu? Aumente o volume de notificações e confira se o aparelho não está no silencioso ou em Não perturbe.
          </p>
        </>
      ) : status === "install" ? (
        <>
          <p>No iPhone, os avisos só funcionam com o sistema na Tela de Início:</p>
          <InstallSteps />
        </>
      ) : status === "denied" ? (
        <Alert tone="warning">
          As notificações deste site estão bloqueadas no navegador. Libere nas configurações do site (ícone ao lado do endereço) e
          recarregue a página.
        </Alert>
      ) : status === "unsupported" ? (
        <Alert>Este navegador não recebe avisos. Use o Chrome, o Edge ou o Firefox atualizados.</Alert>
      ) : (
        <div>
          <Button disabled={pending || status === "loading"} onClick={enable}>
            <Bell aria-hidden className="size-[18px]" />
            {pending ? "Ligando…" : "Ligar avisos neste aparelho"}
          </Button>
        </div>
      )}
      {error ? <Alert tone="danger">{error}</Alert> : null}
    </div>
  );
}

/** Convite em Pedidos e Agenda, para quem tem o link no ar e ainda não ligou os avisos neste aparelho. */
export function AlertPrompt({ what }: { what: "pedido" | "horário" }) {
  const { status, pending, error, enable } = useAlerts();
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    // Só existe no navegador: lido depois da primeira montagem.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (localStorage.getItem("avisos-depois")) setHidden(true);
  }, []);
  if (hidden || (status !== "off" && status !== "install")) return null;
  return (
    <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-lg border border-accent bg-accent-soft px-5 py-4">
      <BellRing aria-hidden className="size-5 shrink-0 text-accent" />
      <p className="min-w-0 flex-1 basis-56">
        <span className="font-medium">Receba um aviso com som quando chegar {what} novo</span>, mesmo com o sistema fechado.
        {error ? <span className="block text-sm text-danger">{error}</span> : null}
      </p>
      <div className="flex items-center gap-1">
        {status === "install" ? (
          <Link href="/app/conta" className={buttonClass("primary", "sm")}>
            Ver como
          </Link>
        ) : (
          <Button size="sm" disabled={pending} onClick={enable}>
            {pending ? "Ligando…" : "Ligar avisos"}
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          aria-label="Agora não"
          onClick={() => {
            localStorage.setItem("avisos-depois", "1");
            setHidden(true);
          }}
        >
          <X aria-hidden className="size-4" />
        </Button>
      </div>
    </div>
  );
}
