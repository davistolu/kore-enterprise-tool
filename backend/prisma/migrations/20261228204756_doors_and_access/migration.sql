-- CreateEnum
CREATE TYPE "DoorMode" AS ENUM ('NORMAL', 'LOCKED', 'OPEN');

-- CreateEnum
CREATE TYPE "CardNeed" AS ENUM ('BASIC', 'STRONG');

-- AlterTable
ALTER TABLE "devices" ADD COLUMN     "list_at" TIMESTAMPTZ(3),
ADD COLUMN     "list_detail" TEXT,
ADD COLUMN     "list_entries" INTEGER,
ADD COLUMN     "list_ok" BOOLEAN,
ADD COLUMN     "list_up_to" INTEGER;

-- CreateTable
CREATE TABLE "doors" (
    "id" UUID NOT NULL,
    "organisation_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "location_id" UUID,
    "controller_id" UUID,
    "controller_door" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "needs" "CardNeed" NOT NULL DEFAULT 'BASIC',
    "mode" "DoorMode" NOT NULL DEFAULT 'NORMAL',
    "mode_reason" TEXT,
    "mode_by" TEXT,
    "mode_at" TIMESTAMPTZ(3),
    "state" TEXT,
    "state_at" TIMESTAMPTZ(3),
    "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "doors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_zones" (
    "id" UUID NOT NULL,
    "organisation_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "access_zones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_hours" (
    "id" UUID NOT NULL,
    "organisation_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "windows" JSONB NOT NULL,
    "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "access_hours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_rules" (
    "id" UUID NOT NULL,
    "organisation_id" UUID NOT NULL,
    "employee_id" UUID,
    "department_id" UUID,
    "door_id" UUID,
    "zone_id" UUID,
    "hours_id" UUID,
    "valid_from" TIMESTAMPTZ(3),
    "valid_until" TIMESTAMPTZ(3),
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(3),
    "ended_by" TEXT,
    "end_reason" TEXT,

    CONSTRAINT "access_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "door_events" (
    "id" UUID NOT NULL,
    "door_id" UUID NOT NULL,
    "server_id" UUID NOT NULL,
    "granted" BOOLEAN,
    "reason" TEXT,
    "state" TEXT,
    "employee_id" UUID,
    "uid" TEXT,
    "decided_by" TEXT,
    "by_name" TEXT,
    "note" TEXT,
    "simulated" BOOLEAN NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "door_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_AccessZoneToDoor" (
    "A" UUID NOT NULL,
    "B" UUID NOT NULL,

    CONSTRAINT "_AccessZoneToDoor_AB_pkey" PRIMARY KEY ("A","B")
);

-- CreateIndex
CREATE INDEX "doors_branch_id_status_idx" ON "doors"("branch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "doors_organisation_id_code_key" ON "doors"("organisation_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "access_zones_organisation_id_code_key" ON "access_zones"("organisation_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "access_hours_organisation_id_code_key" ON "access_hours"("organisation_id", "code");

-- CreateIndex
CREATE INDEX "access_rules_organisation_id_ended_at_idx" ON "access_rules"("organisation_id", "ended_at");

-- CreateIndex
CREATE INDEX "access_rules_employee_id_idx" ON "access_rules"("employee_id");

-- CreateIndex
CREATE INDEX "door_events_door_id_at_idx" ON "door_events"("door_id", "at" DESC);

-- CreateIndex
CREATE INDEX "door_events_employee_id_at_idx" ON "door_events"("employee_id", "at" DESC);

-- CreateIndex
CREATE INDEX "door_events_at_idx" ON "door_events"("at" DESC);

-- CreateIndex
CREATE INDEX "_AccessZoneToDoor_B_index" ON "_AccessZoneToDoor"("B");

-- AddForeignKey
ALTER TABLE "doors" ADD CONSTRAINT "doors_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doors" ADD CONSTRAINT "doors_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doors" ADD CONSTRAINT "doors_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "doors" ADD CONSTRAINT "doors_controller_id_fkey" FOREIGN KEY ("controller_id") REFERENCES "devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_zones" ADD CONSTRAINT "access_zones_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_zones" ADD CONSTRAINT "access_zones_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_hours" ADD CONSTRAINT "access_hours_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_rules" ADD CONSTRAINT "access_rules_organisation_id_fkey" FOREIGN KEY ("organisation_id") REFERENCES "organisations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_rules" ADD CONSTRAINT "access_rules_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_rules" ADD CONSTRAINT "access_rules_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_rules" ADD CONSTRAINT "access_rules_door_id_fkey" FOREIGN KEY ("door_id") REFERENCES "doors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_rules" ADD CONSTRAINT "access_rules_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "access_zones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "access_rules" ADD CONSTRAINT "access_rules_hours_id_fkey" FOREIGN KEY ("hours_id") REFERENCES "access_hours"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "door_events" ADD CONSTRAINT "door_events_door_id_fkey" FOREIGN KEY ("door_id") REFERENCES "doors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "door_events" ADD CONSTRAINT "door_events_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_AccessZoneToDoor" ADD CONSTRAINT "_AccessZoneToDoor_A_fkey" FOREIGN KEY ("A") REFERENCES "access_zones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_AccessZoneToDoor" ADD CONSTRAINT "_AccessZoneToDoor_B_fkey" FOREIGN KEY ("B") REFERENCES "doors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Rules Prisma can't express.
-- A rule is for one person or one department, and covers one door or one zone.
ALTER TABLE "access_rules" ADD CONSTRAINT "access_rule_one_holder" CHECK (num_nonnulls("employee_id", "department_id") = 1);
ALTER TABLE "access_rules" ADD CONSTRAINT "access_rule_one_place" CHECK (num_nonnulls("door_id", "zone_id") = 1);
-- Two live doors can't be wired to the same connection.
CREATE UNIQUE INDEX "doors_one_per_connection" ON "doors"("controller_id", "controller_door") WHERE "status" = 'ACTIVE' AND "controller_id" IS NOT NULL;

-- Door events are a permanent record.
CREATE TRIGGER door_events_permanent BEFORE UPDATE OR DELETE ON "door_events" FOR EACH ROW EXECUTE FUNCTION refuse_event_change();
CREATE TRIGGER door_events_no_truncate BEFORE TRUNCATE ON "door_events" FOR EACH STATEMENT EXECUTE FUNCTION refuse_event_change();
