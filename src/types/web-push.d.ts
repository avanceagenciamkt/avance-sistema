/** Só o que usamos da biblioteca web-push 4 (ela não traz tipos). */
declare module "web-push" {
  export type PushTarget = { endpoint: string; keys: { p256dh: string; auth: string } };
  export function sendNotification(
    subscription: PushTarget,
    payload: string,
    options: {
      vapidDetails: { subject: string; publicKey: string; privateKey: string };
      TTL?: number;
      urgency?: "very-low" | "low" | "normal" | "high";
      timeout?: number;
    },
  ): Promise<{ statusCode: number }>;
}
