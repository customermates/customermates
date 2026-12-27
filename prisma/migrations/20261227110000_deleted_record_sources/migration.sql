CREATE TABLE "DeletedRecordList" (
    "companyId" TEXT NOT NULL,
    "typeId" TEXT NOT NULL,
    "readAllRoleIds" TEXT[],
    "readOwnRoleIds" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeletedRecordList_pkey" PRIMARY KEY ("companyId", "typeId")
);

CREATE TABLE "DeletedRecordReader" (
    "companyId" TEXT NOT NULL,
    "typeId" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeletedRecordReader_pkey" PRIMARY KEY ("companyId", "typeId", "recordId", "userId")
);

CREATE INDEX "DeletedRecordReader_companyId_userId_idx" ON "DeletedRecordReader"("companyId", "userId");

ALTER TABLE "DeletedRecordList" ADD CONSTRAINT "DeletedRecordList_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "DeletedRecordReader" ADD CONSTRAINT "DeletedRecordReader_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "DeletedRecordReader" ADD CONSTRAINT "DeletedRecordReader_companyId_userId_fkey" FOREIGN KEY ("companyId", "userId") REFERENCES "User"("companyId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
