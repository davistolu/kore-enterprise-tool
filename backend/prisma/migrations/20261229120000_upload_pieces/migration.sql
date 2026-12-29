-- CreateTable
CREATE TABLE "upload_pieces" (
    "upload_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "user_id" UUID NOT NULL,
    "data" BYTEA NOT NULL,
    "size" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "upload_pieces_pkey" PRIMARY KEY ("user_id","upload_id","number")
);

-- CreateIndex
CREATE INDEX "upload_pieces_created_at_idx" ON "upload_pieces"("created_at");
