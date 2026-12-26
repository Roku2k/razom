CREATE TABLE "events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"user_id" text,
	"breakfast_id" text,
	"rating" smallint,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
