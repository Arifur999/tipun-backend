-- CreateTable
CREATE TABLE "news" (
    "id" UUID NOT NULL,
    "titleBn" TEXT NOT NULL,
    "textBn" TEXT NOT NULL,
    "titleEn" TEXT,
    "textEn" TEXT,
    "endsAt" TIMESTAMPTZ(3),
    "byMail" BOOLEAN NOT NULL,
    "mailCursor" UUID,
    "mails" INTEGER NOT NULL DEFAULT 0,
    "mailedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "news_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "news_closed" (
    "newsId" UUID NOT NULL,
    "userId" UUID NOT NULL,

    CONSTRAINT "news_closed_pkey" PRIMARY KEY ("newsId","userId")
);

-- CreateIndex
CREATE INDEX "news_closed_userId_idx" ON "news_closed"("userId");

-- AddForeignKey
ALTER TABLE "news_closed" ADD CONSTRAINT "news_closed_newsId_fkey" FOREIGN KEY ("newsId") REFERENCES "news"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "news_closed" ADD CONSTRAINT "news_closed_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Accounts from before there was a notice about a low balance would never have got their first one
UPDATE "businesses" SET "lowTold" = false WHERE "lowBalance" IS NOT NULL AND "balance" >= "lowBalance";
