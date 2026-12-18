CREATE TABLE "platform_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"pix_key" text,
	"pix_name" text,
	"whatsapp" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store_billing" (
	"store_id" text PRIMARY KEY NOT NULL,
	"plan" text NOT NULL,
	"price_cents" integer DEFAULT 0 NOT NULL,
	"due_on" date,
	"due_day" integer,
	"contact_phone" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store_payments" (
	"id" text PRIMARY KEY NOT NULL,
	"store_id" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"months" integer DEFAULT 1 NOT NULL,
	"paid_on" date NOT NULL,
	"method" text NOT NULL,
	"due_before" date NOT NULL,
	"due_after" date NOT NULL,
	"created_by" text,
	"voided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "store_billing" ADD CONSTRAINT "store_billing_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_payments" ADD CONSTRAINT "store_payments_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_payments" ADD CONSTRAINT "store_payments_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_payments_store_idx" ON "store_payments" USING btree ("store_id","created_at");