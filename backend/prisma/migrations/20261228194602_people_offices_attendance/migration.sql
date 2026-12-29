-- CreateEnum
CREATE TYPE "CardTechnology" AS ENUM ('NTAG215', 'DESFIRE_EV2', 'DESFIRE_EV3');

-- CreateEnum
CREATE TYPE "CardStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'REVOKED');

-- CreateEnum
CREATE TYPE "Punch" AS ENUM ('IN', 'OUT', 'BREAK_START', 'BREAK_END');

-- CreateEnum
CREATE TYPE "CorrectionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "OfficeServerStatus" AS ENUM ('WAITING', 'ACTIVE', 'REVOKED');

-- CreateEnum
CREATE TYPE "InboxStatus" AS ENUM ('DONE', 'PROBLEM', 'RESOLVED');

-- CreateEnum
CREATE TYPE "OfficeCommandStatus" AS ENUM ('QUEUED', 'DONE', 'FAILED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "DevicePurpose" AS ENUM ('NONE', 'ATTENDANCE', 'BREAK', 'REGISTRATION', 'DOOR', 'PRINTING');

-- CreateEnum
CREATE TYPE "EmployeeStatus" AS ENUM ('ONBOARDING', 'ACTIVE', 'SUSPENDED', 'LEFT');

-- CreateEnum
CREATE TYPE "EmploymentType" AS ENUM ('FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERN', 'TEMPORARY');

-- AlterTable
ALTER TABLE "organisations" ADD COLUMN     "last_staff_no" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "staff_prefix" TEXT NOT NULL DEFAULT 'KOR';

-- CreateTable
CREATE TABLE "cards" (
    "id" UUID NOT NULL,
    "organisation_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "uid" TEXT NOT NULL,
    "technology" "CardTechnology" NOT NULL,
    "status" "CardStatus" NOT NULL DEFAULT 'ACTIVE',
    "status_reason" TEXT,
    "simulated" BOOLEAN NOT NULL DEFAULT false,
    "valid_until" TIMESTAMPTZ(3),
    "registered_at" TIMESTAMPTZ(3) NOT NULL,
    "registered_by" TEXT NOT NULL,
    "registered_in" TEXT,
    "ended_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shifts" (
    "id" UUID NOT NULL,
    "organisation_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "start" TEXT NOT NULL,
    "end" TEXT NOT NULL,
    "break_minutes" INTEGER NOT NULL DEFAULT 60,
    "days" INTEGER[],
    "late_after_minutes" INTEGER NOT NULL DEFAULT 10,
    "early_before_minutes" INTEGER NOT NULL DEFAULT 10,
    "overtime_after_minutes" INTEGER NOT NULL DEFAULT 30,
    "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_rules" (
    "branch_id" UUID NOT NULL,
    "repeat_tap_seconds" INTEGER NOT NULL DEFAULT 60,
    "forgotten_after_hours" INTEGER NOT NULL DEFAULT 16,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "attendance_rules_pkey" PRIMARY KEY ("branch_id")
);

-- CreateTable
CREATE TABLE "attendance_entries" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "server_id" UUID,
    "card_id" UUID,
    "punch" "Punch" NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "work_day" DATE NOT NULL,
    "method" TEXT NOT NULL,
    "device" TEXT,
    "by_name" TEXT,
    "note" TEXT,
    "simulated" BOOLEAN NOT NULL DEFAULT false,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance_corrections" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "work_day" DATE NOT NULL,
    "entry_id" UUID,
    "punch" "Punch",
    "at" TIMESTAMPTZ(3),
    "reason" TEXT NOT NULL,
    "status" "CorrectionStatus" NOT NULL DEFAULT 'PENDING',
    "requested_by_id" UUID NOT NULL,
    "requested_by" TEXT NOT NULL,
    "decided_by" TEXT,
    "decided_at" TIMESTAMPTZ(3),
    "decision_note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_corrections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "office_servers" (
    "id" UUID NOT NULL,
    "organisation_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "status" "OfficeServerStatus" NOT NULL DEFAULT 'WAITING',
    "public_key" TEXT,
    "next_public_key" TEXT,
    "key_changed_at" TIMESTAMPTZ(3),
    "pairing_hash" TEXT,
    "pairing_expires_at" TIMESTAMPTZ(3),
    "host_name" TEXT,
    "version" TEXT,
    "paired_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "last_seen_at" TIMESTAMPTZ(3),
    "last_event_at" TIMESTAMPTZ(3),
    "last_seq" INTEGER NOT NULL DEFAULT 0,
    "applied_seq" INTEGER NOT NULL DEFAULT 0,
    "applied_at" TIMESTAMPTZ(3),
    "health" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "office_servers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "office_records" (
    "server_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "record_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "data" JSONB,
    "changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "office_records_pkey" PRIMARY KEY ("server_id","kind","record_id")
);

-- CreateTable
CREATE TABLE "office_inbox" (
    "id" UUID NOT NULL,
    "server_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "data" JSONB NOT NULL,
    "status" "InboxStatus" NOT NULL DEFAULT 'DONE',
    "problem" TEXT,
    "resolution" TEXT,
    "resolved_by" TEXT,
    "resolved_at" TIMESTAMPTZ(3),

    CONSTRAINT "office_inbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "office_commands" (
    "id" UUID NOT NULL,
    "server_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "args" JSONB NOT NULL,
    "status" "OfficeCommandStatus" NOT NULL DEFAULT 'QUEUED',
    "detail" TEXT,
    "requested_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "office_commands_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "devices" (
    "id" UUID NOT NULL,
    "server_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "adapter" TEXT NOT NULL,
    "capabilities" TEXT[],
    "simulated" BOOLEAN NOT NULL,
    "state" TEXT NOT NULL,
    "detail" TEXT,
    "state_at" TIMESTAMPTZ(3) NOT NULL,
    "purpose" "DevicePurpose" NOT NULL DEFAULT 'NONE',
    "location_id" UUID,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" UUID NOT NULL,
    "organisation_id" UUID NOT NULL,
    "staff_number" TEXT NOT NULL,
    "first_name" TEXT NOT NULL,
    "middle_name" TEXT,
    "last_name" TEXT NOT NULL,
    "work_email" TEXT,
    "work_phone" TEXT,
    "status" "EmployeeStatus" NOT NULL DEFAULT 'ONBOARDING',
    "employment_type" "EmploymentType" NOT NULL DEFAULT 'FULL_TIME',
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "branch_id" UUID NOT NULL,
    "department_id" UUID NOT NULL,
    "position_id" UUID,
    "manager_id" UUID,
    "shift_id" UUID,
    "user_id" UUID,
    "personal_email" TEXT,
    "personal_phone" TEXT,
    "date_of_birth" DATE,
    "address" TEXT,
    "next_of_kin_name" TEXT,
    "next_of_kin_phone" TEXT,
    "next_of_kin_relation" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_status_changes" (
    "id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "from" "EmployeeStatus",
    "to" "EmployeeStatus" NOT NULL,
    "reason" TEXT,
    "effective_on" DATE NOT NULL,
    "by_name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_status_changes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cards_organisation_id_status_idx" ON "cards"("organisation_id", "status");

-- CreateIndex
CREATE INDEX "cards_employee_id_idx" ON "cards"("employee_id");

-- CreateIndex
CREATE INDEX "cards_uid_idx" ON "cards"("uid");

-- CreateIndex
CREATE UNIQUE INDEX "shifts_organisation_id_code_key" ON "shifts"("organisation_id", "code");

-- CreateIndex
CREATE INDEX "attendance_entries_employee_id_work_day_idx" ON "attendance_entries"("employee_id", "work_day");

-- CreateIndex
CREATE INDEX "attendance_entries_branch_id_work_day_idx" ON "attendance_entries"("branch_id", "work_day");

-- CreateIndex
CREATE INDEX "attendance_corrections_employee_id_work_day_idx" ON "attendance_corrections"("employee_id", "work_day");

-- CreateIndex
CREATE INDEX "attendance_corrections_status_created_at_idx" ON "attendance_corrections"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "office_servers_pairing_hash_key" ON "office_servers"("pairing_hash");

-- CreateIndex
CREATE INDEX "office_servers_organisation_id_status_idx" ON "office_servers"("organisation_id", "status");

-- CreateIndex
CREATE INDEX "office_servers_branch_id_idx" ON "office_servers"("branch_id");

-- CreateIndex
CREATE INDEX "office_records_kind_record_id_idx" ON "office_records"("kind", "record_id");

-- CreateIndex
CREATE UNIQUE INDEX "office_records_server_id_seq_key" ON "office_records"("server_id", "seq");

-- CreateIndex
CREATE INDEX "office_inbox_server_id_received_at_idx" ON "office_inbox"("server_id", "received_at" DESC);

-- CreateIndex
CREATE INDEX "office_inbox_status_received_at_idx" ON "office_inbox"("status", "received_at");

-- CreateIndex
CREATE INDEX "office_inbox_kind_occurred_at_idx" ON "office_inbox"("kind", "occurred_at");

-- CreateIndex
CREATE INDEX "office_commands_server_id_status_idx" ON "office_commands"("server_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "devices_server_id_key_key" ON "devices"("server_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "employees_user_id_key" ON "employees"("user_id");

-- CreateIndex
CREATE INDEX "employees_organisation_id_status_idx" ON "employees"("organisation_id", "status");

-- CreateIndex
CREATE INDEX "employees_branch_id_status_idx" ON "employees"("branch_id", "status");

-- CreateIndex
CREATE INDEX "employees_department_id_idx" ON "employees"("department_id");

-- CreateIndex
CREATE INDEX "employees_manager_id_idx" ON "employees"("manager_id");

-- CreateIndex
CREATE UNIQUE INDEX "employees_organisation_id_staff_number_key" ON "employees"("organisation_id", "staff_number");

-- CreateIndex
CREATE INDEX "employee_status_changes_employee_id_created_at_idx" ON "employee_status_changes"("employee_id", "created_at");

-- AddForeignKey
ALTER TABLE "cards" ADD CONSTRAINT "cards_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shifts" ADD CONSTRAINT "shifts_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_rules" ADD CONSTRAINT "attendance_rules_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_entries" ADD CONSTRAINT "attendance_entries_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_entries" ADD CONSTRAINT "attendance_entries_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "attendance_corrections_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "office_servers" ADD CONSTRAINT "office_servers_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "office_servers" ADD CONSTRAINT "office_servers_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "office_records" ADD CONSTRAINT "office_records_server_id_fkey" FOREIGN KEY ("server_id") REFERENCES "office_servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "office_inbox" ADD CONSTRAINT "office_inbox_server_id_fkey" FOREIGN KEY ("server_id") REFERENCES "office_servers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "office_commands" ADD CONSTRAINT "office_commands_server_id_fkey" FOREIGN KEY ("server_id") REFERENCES "office_servers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_server_id_fkey" FOREIGN KEY ("server_id") REFERENCES "office_servers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "devices" ADD CONSTRAINT "devices_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_position_id_fkey" FOREIGN KEY ("position_id") REFERENCES "positions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_status_changes" ADD CONSTRAINT "employee_status_changes_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rules Prisma can't express.
-- A card number has one live holder at a time, and a person has one live card.
CREATE UNIQUE INDEX "cards_one_live_holder" ON "cards"("organisation_id", "uid") WHERE "status" <> 'REVOKED';
CREATE UNIQUE INDEX "cards_one_live_card" ON "cards"("employee_id") WHERE "status" <> 'REVOKED';
-- Each branch has one live office server.
CREATE UNIQUE INDEX "office_servers_one_live" ON "office_servers"("branch_id") WHERE "status" <> 'REVOKED';
-- A correction either leaves out an entry or adds one, never both.
ALTER TABLE "attendance_corrections" ADD CONSTRAINT "correction_does_one_thing"
  CHECK (("entry_id" IS NOT NULL AND "punch" IS NULL AND "at" IS NULL) OR ("entry_id" IS NULL AND "punch" IS NOT NULL AND "at" IS NOT NULL));
CREATE UNIQUE INDEX "corrections_one_open_per_entry" ON "attendance_corrections"("entry_id") WHERE "entry_id" IS NOT NULL AND "status" <> 'REJECTED';

-- Attendance entries are a permanent record.
CREATE FUNCTION refuse_event_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% keeps a permanent record and cannot be changed', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER attendance_entries_permanent BEFORE UPDATE OR DELETE ON "attendance_entries" FOR EACH ROW EXECUTE FUNCTION refuse_event_change();
CREATE TRIGGER attendance_entries_no_truncate BEFORE TRUNCATE ON "attendance_entries" FOR EACH STATEMENT EXECUTE FUNCTION refuse_event_change();

-- An office event's contents never change. Only its review status may.
CREATE FUNCTION keep_inbox_contents() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.id <> OLD.id OR NEW.server_id <> OLD.server_id OR NEW.kind <> OLD.kind OR NEW.occurred_at <> OLD.occurred_at OR NEW.data <> OLD.data THEN
    RAISE EXCEPTION 'office_inbox keeps a permanent record and cannot be changed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER office_inbox_permanent BEFORE UPDATE OR DELETE ON "office_inbox" FOR EACH ROW EXECUTE FUNCTION keep_inbox_contents();
