"use server";

import { revalidatePath } from "next/cache";
import {
  addProjectItems,
  addStep,
  cancelDeliverable,
  createProject,
  launchPayout,
  moveStep,
  receiveProjectPayment,
  removeStep,
  saveServiceSteps,
  setProjectStatus,
  setStepStatus,
  updateDeliverable,
  updateProject,
  updateStep,
  type ProjectInput,
  type StepInput,
  type TemplateStepInput,
} from "@/server/agency";
import { requireActor } from "@/server/auth/actor";
import {
  addLeadEvent,
  convertLead,
  createLead,
  deleteLead,
  moveLead,
  updateLead,
  type LeadInput,
} from "@/server/crm";
import {
  createContract,
  generateNextCycle,
  setContractStatus,
  updateContract,
  type ContractEditInput,
  type ContractInput,
} from "@/server/contracts";
import { db } from "@/server/db";
import type { ContractStatus, LeadStage, PaymentMethod, StepStatus } from "@/server/db/schema";
import { userMessage } from "@/server/errors";
import type { Permission } from "@/server/auth/permissions";
import type { Actor } from "@/server/errors";

export type Result<T = null> = { ok: true; data: T } | { ok: false; error: string };

/** Executa a regra com a permissão pedida e atualiza as telas. */
async function run<T>(permission: Permission, fn: (actor: Actor) => Promise<T>): Promise<Result<T>> {
  const { actor } = await requireActor(permission);
  try {
    const data = await fn(actor);
    revalidatePath("/app", "layout");
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: userMessage(err) };
  }
}

/* Projetos */

export async function createProjectAction(input: ProjectInput) {
  return run("projects.edit", async (a) => ({ id: (await createProject(db, a, input)).id }));
}
export async function updateProjectAction(id: string, input: Parameters<typeof updateProject>[3]) {
  return run("projects.edit", (a) => updateProject(db, a, id, input));
}
export async function setProjectStatusAction(id: string, status: "active" | "paused" | "canceled") {
  return run("projects.edit", (a) => setProjectStatus(db, a, id, status));
}
export async function addProjectItemsAction(id: string, input: { items: unknown[]; dueDate: string }) {
  return run("projects.edit", (a) => addProjectItems(db, a, id, input));
}
export async function receiveProjectPaymentAction(id: string, input: { amount: string; paymentMethod: PaymentMethod }) {
  return run("sales.create", async (a) => ({ totalCents: (await receiveProjectPayment(db, a, id, input)).totalCents }));
}

/* Entregas e etapas */

export async function updateDeliverableAction(id: string, input: { title: string; price: string; dueDate: string }) {
  return run("projects.edit", (a) => updateDeliverable(db, a, id, input));
}
export async function cancelDeliverableAction(id: string) {
  return run("projects.edit", (a) => cancelDeliverable(db, a, id));
}
export async function addStepAction(deliverableId: string, afterStepId: string | null, input: StepInput) {
  return run("projects.edit", async (a) => {
    await addStep(db, a, deliverableId, afterStepId, input);
    return null;
  });
}
export async function updateStepAction(id: string, input: StepInput) {
  return run("projects.edit", (a) => updateStep(db, a, id, input));
}
export async function removeStepAction(id: string) {
  return run("projects.edit", (a) => removeStep(db, a, id));
}
export async function moveStepAction(id: string, direction: "up" | "down") {
  return run("projects.edit", (a) => moveStep(db, a, id, direction));
}
export async function setStepStatusAction(id: string, status: StepStatus) {
  return run("projects.edit", (a) => setStepStatus(db, a, id, status));
}

/* Ajustes e Finanças */

export async function saveServiceStepsAction(serviceId: string, steps: TemplateStepInput[]) {
  return run("settings.edit", (a) => saveServiceSteps(db, a, serviceId, steps));
}
export async function launchPayoutAction(professionalId: string) {
  return run("finance.edit", (a) => launchPayout(db, a, professionalId));
}

/* CRM */

export async function createLeadAction(input: LeadInput) {
  return run("crm.edit", async (a) => ({ id: (await createLead(db, a, input)).id }));
}
export async function updateLeadAction(id: string, input: LeadInput) {
  return run("crm.edit", (a) => updateLead(db, a, id, input));
}
export async function moveLeadAction(id: string, stage: LeadStage, reason?: string) {
  return run("crm.edit", (a) => moveLead(db, a, id, stage, reason));
}
export async function addLeadEventAction(id: string, input: { type: "nota" | "ligacao" | "reuniao" | "mensagem"; text: string }) {
  return run("crm.edit", (a) => addLeadEvent(db, a, id, input));
}
export async function convertLeadAction(id: string) {
  return run("crm.edit", (a) => convertLead(db, a, id));
}
export async function deleteLeadAction(id: string) {
  return run("crm.edit", (a) => deleteLead(db, a, id));
}

/* Contratos recorrentes */

export async function createContractAction(input: ContractInput) {
  return run("contracts.edit", async (a) => ({ id: (await createContract(db, a, input)).id }));
}
export async function updateContractAction(id: string, input: ContractEditInput) {
  return run("contracts.edit", (a) => updateContract(db, a, id, input));
}
export async function setContractStatusAction(id: string, status: ContractStatus) {
  return run("contracts.edit", (a) => setContractStatus(db, a, id, status));
}
export async function generateNextCycleAction(id: string) {
  return run("contracts.edit", async (a) => ({ projectId: await generateNextCycle(db, a, id) }));
}
