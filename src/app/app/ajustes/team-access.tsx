"use client";

import { Check, Copy, KeyRound, MessageCircle, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  createInviteAction,
  createResetLinkAction,
  removeMemberAction,
  revokeInviteAction,
  updateMemberAction,
} from "@/app/actions/equipe";
import type { Role } from "@/server/db/schema";
import { Button, buttonClass } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { SelectField, TextField } from "@/ui/field";
import { Alert, Badge } from "@/ui/surface";

type Member = { id: string; name: string; email: string; role: Role; professionalId: string | null; isMe: boolean };
type Invite = { id: string; label: string | null; role: Role; expiresAt: string };
type RoleInfo = Record<Role, { label: string; description: string }>;

const ROLE_ORDER: Role[] = ["staff", "manager", "owner"];

/** Link pronto para mandar: copiar ou abrir o WhatsApp com a mensagem. */
function ShareLink({ url, message }: { url: string; message: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <div className="break-all rounded-md border border-border-strong bg-surface-2 px-3 py-2.5 font-mono text-sm">{url}</div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={async () => {
            await navigator.clipboard.writeText(url);
            setCopied(true);
          }}
        >
          {copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
          {copied ? "Copiado" : "Copiar link"}
        </Button>
        <a
          href={`https://wa.me/?text=${encodeURIComponent(`${message}\n${url}`)}`}
          target="_blank"
          rel="noreferrer"
          className={buttonClass("secondary", "sm")}
        >
          <MessageCircle aria-hidden className="size-4" />
          Enviar pelo WhatsApp
        </a>
      </div>
    </div>
  );
}

export function TeamAccess({
  members,
  invites,
  professionals,
  roles,
  storeName,
}: {
  members: Member[];
  invites: Invite[];
  professionals: Array<{ id: string; name: string }>;
  roles: RoleInfo;
  storeName: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [inviting, setInviting] = useState(false);
  const [link, setLink] = useState<{ title: string; url: string; message: string } | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const proOptions = [{ value: "", label: "Nenhum" }, ...professionals.map((p) => ({ value: p.id, label: p.name }))];
  const roleOptions = ROLE_ORDER.map((r) => ({ value: r, label: roles[r].label }));

  function act(fn: () => Promise<{ ok: boolean; error?: string }>, ok?: string) {
    setError(undefined);
    setNotice(undefined);
    start(async () => {
      const r = await fn();
      if (!r.ok) return setError(r.error);
      if (ok) setNotice(ok);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      <ul className="divide-y divide-border rounded-md border border-border">
        {members.map((m) => (
          <li key={m.id} className="flex flex-col gap-3 p-3">
            <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {m.name} {m.isMe ? <Badge tone="info">Você</Badge> : null}
                </p>
                <p className="truncate text-sm text-text-2">{m.email}</p>
              </div>
              {m.isMe ? null : (
                <div className="-mr-1 flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    aria-label={`Gerar link de nova senha para ${m.name}`}
                    onClick={() => {
                      setError(undefined);
                      start(async () => {
                        const r = await createResetLinkAction(m.id);
                        if (!r.ok) return setError(r.error);
                        setLink({
                          title: `Nova senha para ${m.name}`,
                          url: `${window.location.origin}/redefinir/${r.data.token}`,
                          message: `Olá, ${m.name.split(" ")[0]}! Use este link para criar uma nova senha no sistema da ${storeName} (vale por 24 horas):`,
                        });
                      });
                    }}
                  >
                    <KeyRound aria-hidden className="size-4" />
                    Nova senha
                  </Button>
                  <Button variant="ghost" size="sm" className="text-danger hover:text-danger" disabled={pending} onClick={() => setRemoving(m)}>
                    Remover
                  </Button>
                </div>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField
                label="Papel"
                value={m.role}
                disabled={pending}
                options={roleOptions}
                onChange={(e) =>
                  act(() => updateMemberAction(m.id, { role: e.target.value as Role, professionalId: m.professionalId }), `Papel de ${m.name} atualizado.`)
                }
              />
              {professionals.length ? (
                <SelectField
                  label="É o profissional"
                  value={m.professionalId ?? ""}
                  disabled={pending}
                  options={proOptions}
                  onChange={(e) => act(() => updateMemberAction(m.id, { role: m.role, professionalId: e.target.value || null }), "Vínculo salvo.")}
                />
              ) : null}
            </div>
          </li>
        ))}
      </ul>

      {invites.length ? (
        <div>
          <p className="mb-2 text-sm font-medium text-text-2">Convites aguardando</p>
          <ul className="divide-y divide-border rounded-md border border-dashed border-border-strong">
            {invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{i.label || "Sem nome"}</span>
                  <span className="text-text-2"> · {roles[i.role].label} · vale até {i.expiresAt}</span>
                </span>
                <Button variant="ghost" size="sm" disabled={pending} onClick={() => act(() => revokeInviteAction(i.id), "Convite cancelado.")}>
                  Cancelar convite
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div>
        <Button variant="secondary" onClick={() => setInviting(true)}>
          <UserPlus aria-hidden className="size-[18px]" />
          Convidar pessoa
        </Button>
      </div>

      {inviting ? (
        <InviteDialog
          roles={roles}
          proOptions={proOptions}
          showPro={professionals.length > 0}
          onClose={() => setInviting(false)}
          onCreated={(token, label) => {
            setInviting(false);
            router.refresh();
            setLink({
              title: "Convite criado",
              url: `${window.location.origin}/convite/${token}`,
              message: `Olá${label ? `, ${label.split(" ")[0]}` : ""}! Este é o seu convite para acessar o sistema da ${storeName} (vale por 7 dias):`,
            });
          }}
        />
      ) : null}

      {link ? (
        <Dialog open onClose={() => setLink(null)} title={link.title}>
          <div className="flex flex-col gap-4">
            <p className="text-[15px] text-text-2">
              Mande este link para a pessoa. Ele vale uma vez só. Por segurança, ele não aparece de novo depois que você fechar esta janela.
            </p>
            <ShareLink url={link.url} message={link.message} />
            <div className="flex justify-end">
              <Button onClick={() => setLink(null)}>Pronto</Button>
            </div>
          </div>
        </Dialog>
      ) : null}

      {removing ? (
        <Dialog open onClose={() => setRemoving(null)} title={`Remover ${removing.name}?`}>
          <div className="flex flex-col gap-4">
            <p className="text-[15px] text-text-2">
              A pessoa perde o acesso a {storeName} na hora, em todos os aparelhos. O que ela registrou continua no sistema.
            </p>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setRemoving(null)}>
                Voltar
              </Button>
              <Button
                variant="danger"
                disabled={pending}
                onClick={() => {
                  const m = removing;
                  setRemoving(null);
                  act(() => removeMemberAction(m.id), `${m.name} não tem mais acesso.`);
                }}
              >
                Remover acesso
              </Button>
            </div>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}

function InviteDialog({
  roles,
  proOptions,
  showPro,
  onClose,
  onCreated,
}: {
  roles: RoleInfo;
  proOptions: Array<{ value: string; label: string }>;
  showPro: boolean;
  onClose: () => void;
  onCreated: (token: string, label: string) => void;
}) {
  const [role, setRole] = useState<Role>("staff");
  const [label, setLabel] = useState("");
  const [pro, setPro] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  return (
    <Dialog open onClose={onClose} title="Convidar pessoa">
      <div className="flex flex-col gap-4">
        <TextField label="Nome (opcional)" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} hint="Só para você lembrar de quem é o convite." />
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">Papel</legend>
          {ROLE_ORDER.map((r) => (
            <label
              key={r}
              className="flex cursor-pointer gap-3 rounded-md border border-border p-3 has-[:checked]:border-accent has-[:checked]:bg-accent-soft"
            >
              <input type="radio" name="invite-role" className="mt-1 size-4 shrink-0 accent-[var(--accent)]" checked={role === r} onChange={() => setRole(r)} />
              <span>
                <span className="block font-medium">{roles[r].label}</span>
                <span className="block text-sm text-text-2">{roles[r].description}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {showPro ? (
          <SelectField
            label="Esta pessoa é o profissional"
            value={pro}
            options={proOptions}
            onChange={(e) => setPro(e.target.value)}
            hint="Liga o acesso ao cadastro de profissional: ela vê as próprias tarefas primeiro."
          />
        ) : null}
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            disabled={pending}
            onClick={() => {
              setError(undefined);
              start(async () => {
                const r = await createInviteAction({ role, professionalId: pro || null, label });
                if (!r.ok) return setError(r.error);
                onCreated(r.data.token, label);
              });
            }}
          >
            {pending ? "Criando…" : "Criar convite"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
