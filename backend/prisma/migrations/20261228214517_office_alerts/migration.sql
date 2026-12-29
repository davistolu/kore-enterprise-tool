-- AlterTable
ALTER TABLE "office_servers" ADD COLUMN     "alerts" JSONB NOT NULL DEFAULT '[]';
