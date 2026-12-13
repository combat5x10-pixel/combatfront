-- Additive, attributable AI accounting. Historical reservations are preserved.
ALTER TABLE ai_budget_reservations ADD COLUMN trial_id text;
--> statement-breakpoint
ALTER TABLE ai_budget_reservations ADD COLUMN quantum_id text;
--> statement-breakpoint
ALTER TABLE ai_budget_reservations ADD COLUMN model text;
--> statement-breakpoint
ALTER TABLE ai_budget_reservations ADD COLUMN task text;
--> statement-breakpoint
ALTER TABLE ai_budget_reservations ADD COLUMN input_price real;
--> statement-breakpoint
ALTER TABLE ai_budget_reservations ADD COLUMN output_price real;
--> statement-breakpoint
ALTER TABLE ai_budget_reservations ADD COLUMN created_at integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE ai_budget_reservations ADD COLUMN settled_at integer;
--> statement-breakpoint
ALTER TABLE ai_budget_reservations ADD COLUMN input_tokens integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE ai_budget_reservations ADD COLUMN output_tokens integer NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE ai_budget_reservations ADD COLUMN provider_response_id text;
--> statement-breakpoint
ALTER TABLE ai_budget_reservations ADD COLUMN charge_kind text;
--> statement-breakpoint
CREATE INDEX ai_budget_reservations_trial ON ai_budget_reservations(trial_id,quantum_id);
