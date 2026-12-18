"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { EMPTY_LEAD, LeadForm } from "./lead-form";

export function NewLeadButton({ today, seeMoney }: { today: string; seeMoney: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Plus aria-hidden className="size-[18px]" />
        Novo lead
      </Button>
      {open ? (
        <Dialog open onClose={() => setOpen(false)} title="Novo lead">
          <LeadForm initial={EMPTY_LEAD} today={today} seeMoney={seeMoney} onCancel={() => setOpen(false)} />
        </Dialog>
      ) : null}
    </>
  );
}
