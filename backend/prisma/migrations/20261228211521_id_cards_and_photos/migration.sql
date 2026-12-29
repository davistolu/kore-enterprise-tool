-- CreateEnum
CREATE TYPE "IdCardStatus" AS ENUM ('ACTIVE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PrintStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- AlterTable
ALTER TABLE "employees" ADD COLUMN     "photo_at" TIMESTAMPTZ(3),
ADD COLUMN     "photo_key" TEXT;

-- CreateTable
CREATE TABLE "id_cards" (
    "id" UUID NOT NULL,
    "organisation_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "staff_number" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "status" "IdCardStatus" NOT NULL DEFAULT 'ACTIVE',
    "status_reason" TEXT,
    "valid_until" DATE NOT NULL,
    "issued_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(3),

    CONSTRAINT "id_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "print_jobs" (
    "id" UUID NOT NULL,
    "organisation_id" UUID NOT NULL,
    "id_card_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "copies" INTEGER NOT NULL DEFAULT 1,
    "status" "PrintStatus" NOT NULL DEFAULT 'PENDING',
    "detail" TEXT,
    "simulated" BOOLEAN NOT NULL DEFAULT false,
    "sides" JSONB NOT NULL,
    "requested_by" TEXT NOT NULL,
    "requested_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" TIMESTAMPTZ(3),
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "print_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "id_cards_code_key" ON "id_cards"("code");

-- CreateIndex
CREATE INDEX "id_cards_organisation_id_status_idx" ON "id_cards"("organisation_id", "status");

-- CreateIndex
CREATE INDEX "id_cards_employee_id_idx" ON "id_cards"("employee_id");

-- CreateIndex
CREATE INDEX "print_jobs_organisation_id_status_created_at_idx" ON "print_jobs"("organisation_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "print_jobs_device_id_status_idx" ON "print_jobs"("device_id", "status");

-- AddForeignKey
ALTER TABLE "id_cards" ADD CONSTRAINT "id_cards_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "print_jobs" ADD CONSTRAINT "print_jobs_id_card_id_fkey" FOREIGN KEY ("id_card_id") REFERENCES "id_cards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "print_jobs" ADD CONSTRAINT "print_jobs_device_id_fkey" FOREIGN KEY ("device_id") REFERENCES "devices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rules Prisma can't express.
-- Nobody has two good ID cards at once.
CREATE UNIQUE INDEX "id_cards_one_active" ON "id_cards"("employee_id") WHERE "status" = 'ACTIVE';
ALTER TABLE "print_jobs" ADD CONSTRAINT "print_jobs_copies" CHECK ("copies" BETWEEN 1 AND 5);
ALTER TABLE "employees" ADD CONSTRAINT "employees_photo_whole" CHECK (("photo_key" IS NULL) = ("photo_at" IS NULL));
