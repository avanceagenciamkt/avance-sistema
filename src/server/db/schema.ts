import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { PLANS } from "../../lib/billing";
import type { WeekHours } from "@/lib/booking";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/* ---------------------------------------------------------------------------
 * Login (tabelas usadas pelo Better Auth; os nomes das chaves são os dele)
 * ------------------------------------------------------------------------- */

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Limite de tentativas do login, guardado no banco para valer em todas as instâncias do servidor. */
export const rateLimit = pgTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

/* ---------------------------------------------------------------------------
 * Lojas e papéis
 * ------------------------------------------------------------------------- */

export const SEGMENTS = ["barbearia", "salao", "assados", "agencia"] as const;
export type Segment = (typeof SEGMENTS)[number];

export const ROLES = ["owner", "manager", "staff"] as const;
export type Role = (typeof ROLES)[number];

export const stores = pgTable("stores", {
  id: id(),
  name: text("name").notNull(),
  segment: text("segment", { enum: SEGMENTS }).notNull(),
  /** Cor de destaque da loja (hex). A interface checa o contraste antes de usar. */
  accentColor: text("accent_color").notNull().default("#E8590C"),
  /** Logo da loja já reduzida no navegador (data URL de imagem, até ~150 KB). */
  logo: text("logo"),
  status: text("status", { enum: ["active", "suspended"] })
    .notNull()
    .default("active"),
  /** Cartão fidelidade: carimbos para completar e o brinde. */
  loyaltyEnabled: boolean("loyalty_enabled").notNull().default(true),
  loyaltyTotal: integer("loyalty_total").notNull().default(10),
  loyaltyReward: text("loyalty_reward").notNull().default("1 serviço grátis"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const memberships = pgTable(
  "memberships",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role", { enum: ROLES }).notNull(),
    /** Cadastro de profissional desta pessoa na loja (para "minhas tarefas"). */
    professionalId: text("professional_id").references((): AnyPgColumn => professionals.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("memberships_store_user_uq").on(t.storeId, t.userId),
    index("memberships_user_idx").on(t.userId),
  ],
);

/* ---------------------------------------------------------------------------
 * Clientes
 * ------------------------------------------------------------------------- */

export const customers = pgTable(
  "customers",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Nome em minúsculas e sem acento, para a busca. */
    searchName: text("search_name").notNull(),
    /** Só dígitos, com DDD (ex.: 11987654321). */
    phone: text("phone"),
    birthday: date("birthday"),
    notes: text("notes"),
    /** Aceitou receber mensagens da loja (LGPD). */
    marketingConsent: boolean("marketing_consent").notNull().default(false),
    /** Carimbos atuais. Cada mudança tem uma linha em loyalty_events. */
    stamps: integer("stamps").notNull().default(0),
    lastVisitAt: timestamp("last_visit_at", { withTimezone: true }),
    /** Exclusão: os dados pessoais são apagados e as vendas continuam no faturamento. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("customers_store_name_idx").on(t.storeId, t.searchName),
    uniqueIndex("customers_store_phone_uq")
      .on(t.storeId, t.phone)
      .where(sql`${t.deletedAt} is null and ${t.phone} is not null`),
  ],
);

/* ---------------------------------------------------------------------------
 * Serviços e produtos (o que a loja vende)
 * ------------------------------------------------------------------------- */

export const services = pgTable(
  "services",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    priceCents: integer("price_cents").notNull(),
    durationMin: integer("duration_min"),
    active: boolean("active").notNull().default(true),
    /** Aparece no link público de agendamento. */
    onlineBooking: boolean("online_booking").notNull().default(true),
    /** Texto curto do cardápio: o que acompanha, quantas pessoas serve. */
    description: text("description"),
    /** Dia em que acabou: some dos pedidos online para aquele dia. */
    soldOutOn: date("sold_out_on"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("services_store_idx").on(t.storeId, t.active, t.sortOrder)],
);

/** Foto de cada produto do cardápio, separada para as listas não carregarem imagem. */
export const productPhotos = pgTable(
  "product_photos",
  {
    /** Faz parte do endereço público (/foto/<id>) e muda a cada troca. */
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    serviceId: text("service_id")
      .notNull()
      .unique()
      .references(() => services.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    /** Imagem em base64. */
    data: text("data").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("product_photos_store_idx").on(t.storeId)],
);

/**
 * Aparelhos que recebem avisos. Presos à sessão: saiu da conta, trocou a senha ou perdeu o acesso,
 * o aparelho deixa de receber.
 */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sessionId: text("session_id")
      .notNull()
      .references(() => session.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("push_subscriptions_user_idx").on(t.userId), index("push_subscriptions_session_idx").on(t.sessionId)],
);

/* ---------------------------------------------------------------------------
 * Profissionais (quem atende). Não precisam ter login no sistema.
 * ------------------------------------------------------------------------- */

export const professionals = pgTable(
  "professionals",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    active: boolean("active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    /** Comissão sobre o que o profissional vende, em % inteiro (0 a 100). */
    commissionPercent: integer("commission_percent").notNull().default(0),
    /** Dias da semana em que atende pelo link público (0 = domingo). Vazio no banco: todos. */
    bookingDays: jsonb("booking_days").$type<number[]>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("professionals_store_idx").on(t.storeId, t.active, t.sortOrder)],
);

export type Professional = typeof professionals.$inferSelect;

/* ---------------------------------------------------------------------------
 * Despesas e contas a pagar
 * ------------------------------------------------------------------------- */

export const EXPENSE_CATEGORIES = [
  "aluguel",
  "contas",
  "produtos",
  "equipe",
  "comissao",
  "impostos",
  "marketing",
  "manutencao",
  "outros",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const expenses = pgTable(
  "expenses",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    description: text("description").notNull(),
    category: text("category", { enum: EXPENSE_CATEGORIES }).notNull(),
    amountCents: integer("amount_cents").notNull(),
    /** A despesa conta no mês do vencimento. */
    dueDate: date("due_date").notNull(),
    paidOn: date("paid_on"),
    /** Comissão: de quem e de qual mês ("2026-12"). Uma por profissional e mês. */
    professionalId: text("professional_id").references(() => professionals.id, { onDelete: "set null" }),
    refMonth: text("ref_month"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("expenses_store_due_idx").on(t.storeId, t.dueDate),
    uniqueIndex("expenses_commission_uq")
      .on(t.storeId, t.professionalId, t.refMonth)
      .where(sql`${t.deletedAt} is null and ${t.category} = 'comissao'`),
  ],
);

export type Expense = typeof expenses.$inferSelect;

/* ---------------------------------------------------------------------------
 * Caixa por turno
 * ------------------------------------------------------------------------- */

export const cashSessions = pgTable(
  "cash_sessions",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["open", "closed"] })
      .notNull()
      .default("open"),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
    openedBy: text("opened_by").references(() => user.id, { onDelete: "set null" }),
    /** Troco que ficou na gaveta ao abrir. */
    openingCents: integer("opening_cents").notNull(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedBy: text("closed_by").references(() => user.id, { onDelete: "set null" }),
    /** Dinheiro contado na gaveta ao fechar. */
    countedCents: integer("counted_cents"),
    /** Dinheiro que deveria haver, calculado no fechamento (fica gravado). */
    expectedCents: integer("expected_cents"),
    differenceCents: integer("difference_cents"),
    closingNotes: text("closing_notes"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("cash_sessions_store_opened_idx").on(t.storeId, t.openedAt),
    // No máximo um caixa aberto por loja.
    uniqueIndex("cash_sessions_one_open_uq")
      .on(t.storeId)
      .where(sql`${t.status} = 'open'`),
  ],
);

export const CASH_MOVEMENT_TYPES = ["suprimento", "sangria"] as const;
export type CashMovementType = (typeof CASH_MOVEMENT_TYPES)[number];

export const cashMovements = pgTable(
  "cash_movements",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    sessionId: text("session_id")
      .notNull()
      .references(() => cashSessions.id, { onDelete: "cascade" }),
    type: text("type", { enum: CASH_MOVEMENT_TYPES }).notNull(),
    /** Sempre positivo; o tipo diz se entra ou sai. */
    amountCents: integer("amount_cents").notNull(),
    reason: text("reason").notNull(),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("cash_movements_session_idx").on(t.sessionId, t.createdAt)],
);

export type CashSession = typeof cashSessions.$inferSelect;

/* ---------------------------------------------------------------------------
 * Vendas: fonte única do faturamento
 * ------------------------------------------------------------------------- */

export const PAYMENT_METHODS = ["pix", "dinheiro", "debito", "credito", "outro"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const sales = pgTable(
  "sales",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    customerId: text("customer_id").references(() => customers.id, { onDelete: "restrict" }),
    /** Quem fez o atendimento (base para comissão). */
    professionalId: text("professional_id").references(() => professionals.id, { onDelete: "set null" }),
    /** Turno de caixa aberto no momento da venda (vazio se o caixa estava fechado). */
    cashSessionId: text("cash_session_id").references(() => cashSessions.id, { onDelete: "set null" }),
    /** Quando a venda aconteceu (pode ser diferente de quando foi lançada). */
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    paymentMethod: text("payment_method", { enum: PAYMENT_METHODS }).notNull(),
    totalCents: integer("total_cents").notNull(),
    status: text("status", { enum: ["completed", "voided"] })
      .notNull()
      .default("completed"),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: text("voided_by").references(() => user.id, { onDelete: "set null" }),
    voidReason: text("void_reason"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("sales_store_occurred_idx").on(t.storeId, t.occurredAt),
    index("sales_customer_idx").on(t.customerId, t.occurredAt),
    index("sales_cash_session_idx").on(t.cashSessionId),
  ],
);

export const saleItems = pgTable(
  "sale_items",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    saleId: text("sale_id")
      .notNull()
      .references(() => sales.id, { onDelete: "cascade" }),
    serviceId: text("service_id").references(() => services.id, { onDelete: "set null" }),
    /** Nome e preço do momento da venda: mudar o preço depois não altera o passado. */
    description: text("description").notNull(),
    unitPriceCents: integer("unit_price_cents").notNull(),
    quantity: integer("quantity").notNull(),
    totalCents: integer("total_cents").notNull(),
    /** Ordem em que os itens foram lançados. */
    position: integer("position").notNull().default(0),
  },
  (t) => [index("sale_items_sale_idx").on(t.saleId)],
);

/* ---------------------------------------------------------------------------
 * Agenda (barbearia, salão)
 * ------------------------------------------------------------------------- */

export const APPOINTMENT_STATUSES = ["scheduled", "confirmed", "done", "no_show", "canceled"] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const appointments = pgTable(
  "appointments",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    customerId: text("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),
    professionalId: text("professional_id").references(() => professionals.id, { onDelete: "set null" }),
    serviceId: text("service_id").references(() => services.id, { onDelete: "set null" }),
    /** Nome e preço do serviço no momento do agendamento. */
    serviceName: text("service_name").notNull(),
    priceCents: integer("price_cents").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    status: text("status", { enum: APPOINTMENT_STATUSES }).notNull().default("scheduled"),
    notes: text("notes"),
    /** Venda gerada ao concluir. */
    saleId: text("sale_id").references(() => sales.id, { onDelete: "set null" }),
    /** Quem marcou: a equipe ou o próprio cliente, pelo link público. */
    source: text("source", { enum: ["staff", "online"] })
      .notNull()
      .default("staff"),
    /** Marcado pelo cliente e ainda sem resposta da loja (só quando a loja aprova um a um). */
    awaitingApproval: boolean("awaiting_approval").notNull().default(false),
    /** SHA-256 do código que o cliente recebe para ver e cancelar o horário. */
    publicTokenHash: text("public_token_hash"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("appointments_public_token_uq").on(t.publicTokenHash),
    index("appointments_store_starts_idx").on(t.storeId, t.startsAt),
    index("appointments_customer_idx").on(t.customerId, t.startsAt),
  ],
);

export type Appointment = typeof appointments.$inferSelect;

/** Link público (agendamento ou pedidos, conforme o tipo da loja): uma linha por loja que já configurou. */
export const bookingSettings = pgTable("booking_settings", {
  storeId: text("store_id")
    .primaryKey()
    .references(() => stores.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").notNull().default(false),
  /** Endereço: /agendar/<slug> ou /pedir/<slug> */
  slug: text("slug").notNull().unique(),
  hours: jsonb("hours").$type<WeekHours>().notNull(),
  /** De quantos em quantos minutos começam os horários oferecidos. */
  slotMin: integer("slot_min").notNull().default(30),
  minNoticeMin: integer("min_notice_min").notNull().default(60),
  maxDays: integer("max_days").notNull().default(30),
  /** true: entra direto na agenda; false: a loja aprova cada um. */
  autoConfirm: boolean("auto_confirm").notNull().default(true),
  /** WhatsApp da loja mostrado ao cliente (só dígitos). */
  contactPhone: text("contact_phone"),
  /* Só para lojas de pedidos. */
  pickup: boolean("pickup").notNull().default(true),
  delivery: boolean("delivery").notNull().default(false),
  deliveryFeeCents: integer("delivery_fee_cents").notNull().default(0),
  /** Onde a loja entrega, em texto livre. */
  deliveryArea: text("delivery_area"),
  minOrderCents: integer("min_order_cents").notNull().default(0),
  /** Quantos pedidos cabem em cada horário; vazio: sem limite. */
  maxPerSlot: integer("max_per_slot"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export type BookingSettings = typeof bookingSettings.$inferSelect;

/** Feriados, férias e folgas em que o link não oferece horários. */
export const bookingClosures = pgTable(
  "booking_closures",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    /** Vazio: a loja inteira. */
    professionalId: text("professional_id").references(() => professionals.id, { onDelete: "cascade" }),
    startDay: date("start_day").notNull(),
    endDay: date("end_day").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("booking_closures_store_idx").on(t.storeId, t.endDay)],
);

/* ---------------------------------------------------------------------------
 * Pedidos (assados, marmitas)
 * ------------------------------------------------------------------------- */

export const ORDER_STATUSES = ["received", "preparing", "ready", "done", "canceled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const orders = pgTable(
  "orders",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    customerId: text("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),
    fulfillment: text("fulfillment", { enum: ["pickup", "delivery"] }).notNull(),
    address: text("address"),
    deliveryFeeCents: integer("delivery_fee_cents").notNull().default(0),
    /** Data e hora combinadas para retirada ou entrega. */
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
    status: text("status", { enum: ORDER_STATUSES }).notNull().default("received"),
    /** Itens + taxa de entrega. */
    totalCents: integer("total_cents").notNull(),
    notes: text("notes"),
    saleId: text("sale_id").references(() => sales.id, { onDelete: "set null" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    /** "online": feito pelo próprio cliente no link da loja. */
    source: text("source", { enum: ["staff", "online"] }).notNull().default("staff"),
    /** Pedido do link esperando a loja aceitar. */
    awaitingApproval: boolean("awaiting_approval").notNull().default(false),
    /** Código da página do cliente; só o hash fica guardado. */
    publicTokenHash: text("public_token_hash").unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("orders_store_scheduled_idx").on(t.storeId, t.scheduledFor),
    index("orders_customer_idx").on(t.customerId),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    serviceId: text("service_id").references(() => services.id, { onDelete: "set null" }),
    description: text("description").notNull(),
    unitPriceCents: integer("unit_price_cents").notNull(),
    quantity: integer("quantity").notNull(),
    totalCents: integer("total_cents").notNull(),
    /** Ordem em que os itens foram lançados (a cozinha lê nessa ordem). */
    position: integer("position").notNull().default(0),
  },
  (t) => [index("order_items_order_idx").on(t.orderId)],
);

export type Order = typeof orders.$inferSelect;

/* ---------------------------------------------------------------------------
 * Fidelidade: cada carimbo, resgate e ajuste
 * ------------------------------------------------------------------------- */

export const LOYALTY_EVENT_TYPES = ["stamp", "redeem", "reversal"] as const;

export const loyaltyEvents = pgTable(
  "loyalty_events",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    customerId: text("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    type: text("type", { enum: LOYALTY_EVENT_TYPES }).notNull(),
    /** +1 no carimbo, −total no resgate, −1 no estorno de uma venda carimbada. */
    delta: integer("delta").notNull(),
    saleId: text("sale_id").references(() => sales.id, { onDelete: "set null" }),
    reward: text("reward"),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    index("loyalty_customer_idx").on(t.customerId, t.createdAt),
    index("loyalty_sale_idx").on(t.saleId),
  ],
);

/* ---------------------------------------------------------------------------
 * Agência: etapas padrão de cada serviço, projetos, entregas e etapas
 * ------------------------------------------------------------------------- */

/** Modelo de processo de um serviço (ex.: Reel → Roteiro, Gravação, Edição, Aprovação, Publicação). */
export const serviceSteps = pgTable(
  "service_steps",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    serviceId: text("service_id")
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull().default(0),
    /** Quem costuma fazer e quanto recebe por etapa entregue. */
    professionalId: text("professional_id").references(() => professionals.id, { onDelete: "set null" }),
    payCents: integer("pay_cents").notNull().default(0),
    /** Dias de trabalho previstos para a etapa (base para calcular os prazos). */
    days: integer("days").notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [index("service_steps_service_idx").on(t.serviceId, t.position)],
);

export const PROJECT_STATUSES = ["active", "paused", "done", "canceled"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const projects = pgTable(
  "projects",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    customerId: text("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    status: text("status", { enum: PROJECT_STATUSES }).notNull().default("active"),
    startDate: date("start_date").notNull(),
    dueDate: date("due_date").notNull(),
    notes: text("notes"),
    /** Valor cobrado do cliente: soma das entregas (recalculada a cada mudança). */
    priceCents: integer("price_cents").notNull().default(0),
    /** Já recebido do cliente (vendas geradas pelo projeto). */
    receivedCents: integer("received_cents").notNull().default(0),
    /** Lead do CRM que virou este projeto. */
    leadId: text("lead_id"),
    /** Valor fixo do pacote (mês de contrato); o preço é este valor mais as entregas avulsas. */
    baseCents: integer("base_cents").notNull().default(0),
    /** Contrato recorrente que gerou este projeto, e o ciclo ("YYYY-MM" do início). */
    contractId: text("contract_id").references((): AnyPgColumn => contracts.id, { onDelete: "set null" }),
    period: text("period"),
    /** Vencimento da mensalidade deste ciclo. */
    billingDueDate: date("billing_due_date"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("projects_store_status_idx").on(t.storeId, t.status, t.dueDate),
    index("projects_customer_idx").on(t.customerId),
    uniqueIndex("projects_contract_period_uq").on(t.contractId, t.period),
    index("projects_billing_idx").on(t.storeId, t.billingDueDate),
  ],
);

export const deliverables = pgTable(
  "deliverables",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    serviceId: text("service_id").references(() => services.id, { onDelete: "set null" }),
    /** "Reel 1 de 4", "Tráfego pago (adicional)". */
    title: text("title").notNull(),
    priceCents: integer("price_cents").notNull().default(0),
    dueDate: date("due_date").notNull(),
    position: integer("position").notNull().default(0),
    /** Fica preenchido quando todas as etapas terminam. */
    completedAt: timestamp("completed_at", { withTimezone: true }),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("deliverables_project_idx").on(t.projectId, t.position)],
);

export const STEP_STATUSES = ["todo", "doing", "done"] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

export const deliverableSteps = pgTable(
  "deliverable_steps",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    deliverableId: text("deliverable_id")
      .notNull()
      .references(() => deliverables.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull().default(0),
    professionalId: text("professional_id").references(() => professionals.id, { onDelete: "set null" }),
    /** Valor pago ao profissional por esta etapa entregue. */
    payCents: integer("pay_cents").notNull().default(0),
    dueDate: date("due_date").notNull(),
    status: text("status", { enum: STEP_STATUSES }).notNull().default("todo"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completedBy: text("completed_by").references(() => user.id, { onDelete: "set null" }),
    /** Despesa de repasse que pagou esta etapa. */
    payoutExpenseId: text("payout_expense_id").references(() => expenses.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("deliverable_steps_deliverable_idx").on(t.deliverableId, t.position),
    index("deliverable_steps_store_due_idx").on(t.storeId, t.status, t.dueDate),
    index("deliverable_steps_professional_idx").on(t.storeId, t.professionalId),
  ],
);

/* ---------------------------------------------------------------------------
 * CRM: leads e o histórico da relação
 * ------------------------------------------------------------------------- */

export const LEAD_STAGES = ["novo", "contato", "qualificado", "proposta", "negociacao", "ganho", "perdido"] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];

export const LEAD_SOURCES = ["instagram", "whatsapp", "indicacao", "site", "google", "evento", "outro"] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

export const leads = pgTable(
  "leads",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    company: text("company"),
    phone: text("phone"),
    email: text("email"),
    source: text("source", { enum: LEAD_SOURCES }).notNull().default("outro"),
    stage: text("stage", { enum: LEAD_STAGES }).notNull().default("novo"),
    /** Valor estimado por mês, em centavos. */
    valueCents: integer("value_cents").notNull().default(0),
    /** Qualificação: tem verba, fala com quem decide, a necessidade é clara, quer começar logo. */
    hasBudget: boolean("has_budget").notNull().default(false),
    isDecisionMaker: boolean("is_decision_maker").notNull().default(false),
    hasNeed: boolean("has_need").notNull().default(false),
    hasTiming: boolean("has_timing").notNull().default(false),
    nextAction: text("next_action"),
    nextActionDate: date("next_action_date"),
    notes: text("notes"),
    lostReason: text("lost_reason"),
    customerId: text("customer_id").references(() => customers.id, { onDelete: "set null" }),
    stageChangedAt: timestamp("stage_changed_at", { withTimezone: true }).notNull().defaultNow(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("leads_store_stage_idx").on(t.storeId, t.stage),
    index("leads_store_next_idx").on(t.storeId, t.nextActionDate),
  ],
);

export const LEAD_EVENT_TYPES = ["nota", "ligacao", "reuniao", "mensagem", "etapa"] as const;
export type LeadEventType = (typeof LEAD_EVENT_TYPES)[number];

export const leadEvents = pgTable(
  "lead_events",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    leadId: text("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    type: text("type", { enum: LEAD_EVENT_TYPES }).notNull(),
    text: text("text"),
    fromStage: text("from_stage", { enum: LEAD_STAGES }),
    toStage: text("to_stage", { enum: LEAD_STAGES }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("lead_events_lead_idx").on(t.leadId, t.createdAt)],
);

/* ---------------------------------------------------------------------------
 * Agência: contratos recorrentes (pacotes mensais)
 * ------------------------------------------------------------------------- */

export const CONTRACT_STATUSES = ["active", "paused", "canceled"] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

export const contracts = pgTable(
  "contracts",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    customerId: text("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),
    title: text("title").notNull(),
    status: text("status", { enum: CONTRACT_STATUSES }).notNull().default("active"),
    monthlyCents: integer("monthly_cents").notNull(),
    /** Dia do mês em que vence a mensalidade (1 a 28). */
    billingDay: integer("billing_day").notNull(),
    /** Início do primeiro ciclo; cada ciclo começa no mesmo dia dos meses seguintes. */
    startDate: date("start_date").notNull(),
    /** Último dia de contrato (fim da fidelidade), se houver. */
    endDate: date("end_date"),
    /** Próximo ciclo a gerar (0 = o primeiro). */
    nextCycle: integer("next_cycle").notNull().default(0),
    spread: boolean("spread").notNull().default(true),
    notes: text("notes"),
    leadId: text("lead_id"),
    canceledAt: timestamp("canceled_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("contracts_store_status_idx").on(t.storeId, t.status), index("contracts_customer_idx").on(t.customerId)],
);

/** O que entra no pacote todo mês: serviços com quantidade, ou itens livres (sem etapas). */
export const contractItems = pgTable(
  "contract_items",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    contractId: text("contract_id")
      .notNull()
      .references(() => contracts.id, { onDelete: "cascade" }),
    serviceId: text("service_id").references(() => services.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    quantity: integer("quantity").notNull().default(1),
    position: integer("position").notNull().default(0),
  },
  (t) => [index("contract_items_contract_idx").on(t.contractId, t.position)],
);

/* ---------------------------------------------------------------------------
 * Acessos: convites para a equipe e links de nova senha (sem envio de e-mail)
 * ------------------------------------------------------------------------- */

export const ACCESS_LINK_KINDS = ["invite", "reset"] as const;
export type AccessLinkKind = (typeof ACCESS_LINK_KINDS)[number];

export const accessLinks = pgTable(
  "access_links",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ACCESS_LINK_KINDS }).notNull(),
    /** SHA-256 do código do link; o código em si nunca é guardado. */
    tokenHash: text("token_hash").notNull(),
    /** Convite: papel e profissional que a pessoa recebe ao entrar. */
    role: text("role", { enum: ROLES }),
    professionalId: text("professional_id").references(() => professionals.id, { onDelete: "set null" }),
    /** Nova senha: de quem é a conta. */
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    label: text("label"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    usedBy: text("used_by").references(() => user.id, { onDelete: "set null" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("access_links_token_uq").on(t.tokenHash), index("access_links_store_idx").on(t.storeId, t.kind)],
);

export type AccessLink = typeof accessLinks.$inferSelect;
export type Contract = typeof contracts.$inferSelect;
export type ContractItem = typeof contractItems.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type Deliverable = typeof deliverables.$inferSelect;
export type DeliverableStep = typeof deliverableSteps.$inferSelect;
export type Lead = typeof leads.$inferSelect;
export type Store = typeof stores.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type Service = typeof services.$inferSelect;
export type Sale = typeof sales.$inferSelect;

/* ---------------------------------------------------------------------------
 * Mensalidade do próprio sistema: o que cada loja paga para a AVANCE
 * ------------------------------------------------------------------------- */

/** Plano da loja. Sem linha aqui: a AVANCE ainda não definiu, e a loja funciona normalmente. */
export const storeBilling = pgTable("store_billing", {
  storeId: text("store_id")
    .primaryKey()
    .references(() => stores.id, { onDelete: "cascade" }),
  plan: text("plan", { enum: PLANS }).notNull(),
  priceCents: integer("price_cents").notNull().default(0),
  /** Próximo vencimento, ou último dia do teste. */
  dueOn: date("due_on", { mode: "string" }),
  /** Dia combinado do vencimento (31 vence no último dia dos meses curtos). */
  dueDay: integer("due_day"),
  contactPhone: text("contact_phone"),
  note: text("note"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Mensalidades recebidas. Desfazer marca `voidedAt`; nada é apagado. */
export const storePayments = pgTable(
  "store_payments",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    amountCents: integer("amount_cents").notNull(),
    months: integer("months").notNull().default(1),
    paidOn: date("paid_on", { mode: "string" }).notNull(),
    method: text("method", { enum: PAYMENT_METHODS }).notNull(),
    dueBefore: date("due_before", { mode: "string" }).notNull(),
    dueAfter: date("due_after", { mode: "string" }).notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("store_payments_store_idx").on(t.storeId, t.createdAt)],
);

/** Uma linha só ("avance"): para onde as lojas pagam e com quem falam. */
export const platformSettings = pgTable("platform_settings", {
  id: text("id").primaryKey(),
  pixKey: text("pix_key"),
  pixName: text("pix_name"),
  whatsapp: text("whatsapp"),
  updatedAt: updatedAt(),
});

/* ---------------------------------------------------------------------------
 * Auditoria: quem fez o quê, quando
 * ------------------------------------------------------------------------- */

export const auditLog = pgTable(
  "audit_log",
  {
    id: id(),
    storeId: text("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    data: jsonb("data"),
    createdAt: createdAt(),
  },
  (t) => [index("audit_store_created_idx").on(t.storeId, t.createdAt)],
);
