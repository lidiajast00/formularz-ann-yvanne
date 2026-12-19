-- SSMS: select the dedicated dev01 test database first. Do not run on master.
SET XACT_ABORT ON;
IF DB_NAME() IN ('master','model','msdb','tempdb') THROW 50000, 'Select your test database first.', 1;
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.Submissions', N'U') IS NULL
BEGIN
 CREATE TABLE dbo.Submissions (
   [Sequence] bigint IDENTITY(1,1) NOT NULL PRIMARY KEY,
   Id uniqueidentifier NOT NULL DEFAULT NEWID() UNIQUE,
   PatientId uniqueidentifier NOT NULL DEFAULT NEWID() UNIQUE,
   FirstName nvarchar(100) NOT NULL, LastName nvarchar(100) NOT NULL,
   Phone nvarchar(25) NOT NULL, Email nvarchar(200) NULL,
   Reason nvarchar(50) NOT NULL, Status nvarchar(20) NOT NULL,
   CreatedUtc datetime2(7) NOT NULL DEFAULT SYSUTCDATETIME(),
   SenderFirst nvarchar(100) NULL, SenderLast nvarchar(100) NULL,
   Description nvarchar(4000) NULL, Recipient nvarchar(200) NULL, MailStatus nvarchar(120) NULL,
   LookupPasswordHash nvarchar(200) NULL, LookupPasswordSalt nvarchar(100) NULL,
   ConsultationResponse nvarchar(max) NULL, ConsultationUpdatedUtc datetime2(7) NULL,
   ConsultationAuthorName nvarchar(200) NULL, ConsultationAuthorEmail nvarchar(200) NULL
 );
 CREATE INDEX IX_Submissions_CreatedUtc ON dbo.Submissions(CreatedUtc DESC);
END
ELSE
BEGIN
 IF COL_LENGTH('dbo.Submissions','Sequence') IS NULL
    EXEC(N'ALTER TABLE dbo.Submissions ADD [Sequence] bigint IDENTITY(1,1) NOT NULL UNIQUE;');
 IF COL_LENGTH('dbo.Submissions','PatientId') IS NULL
    EXEC(N'ALTER TABLE dbo.Submissions ADD PatientId uniqueidentifier NOT NULL DEFAULT NEWID() UNIQUE;');
 IF COL_LENGTH('dbo.Submissions','SenderFirst') IS NULL ALTER TABLE dbo.Submissions ADD SenderFirst nvarchar(100) NULL;
 IF COL_LENGTH('dbo.Submissions','SenderLast') IS NULL ALTER TABLE dbo.Submissions ADD SenderLast nvarchar(100) NULL;
 IF COL_LENGTH('dbo.Submissions','Description') IS NULL ALTER TABLE dbo.Submissions ADD Description nvarchar(4000) NULL;
 IF COL_LENGTH('dbo.Submissions','Recipient') IS NULL ALTER TABLE dbo.Submissions ADD Recipient nvarchar(200) NULL;
 IF COL_LENGTH('dbo.Submissions','MailStatus') IS NULL ALTER TABLE dbo.Submissions ADD MailStatus nvarchar(120) NULL;
 IF COL_LENGTH('dbo.Submissions','LookupPasswordHash') IS NULL ALTER TABLE dbo.Submissions ADD LookupPasswordHash nvarchar(200) NULL;
 IF COL_LENGTH('dbo.Submissions','LookupPasswordSalt') IS NULL ALTER TABLE dbo.Submissions ADD LookupPasswordSalt nvarchar(100) NULL;
 IF COL_LENGTH('dbo.Submissions','ConsultationResponse') IS NULL ALTER TABLE dbo.Submissions ADD ConsultationResponse nvarchar(max) NULL;
 IF COL_LENGTH('dbo.Submissions','ConsultationUpdatedUtc') IS NULL ALTER TABLE dbo.Submissions ADD ConsultationUpdatedUtc datetime2(7) NULL;
 IF COL_LENGTH('dbo.Submissions','ConsultationAuthorName') IS NULL ALTER TABLE dbo.Submissions ADD ConsultationAuthorName nvarchar(200) NULL;
 IF COL_LENGTH('dbo.Submissions','ConsultationAuthorEmail') IS NULL ALTER TABLE dbo.Submissions ADD ConsultationAuthorEmail nvarchar(200) NULL;
END;
IF COL_LENGTH('dbo.Submissions','SenderPwz') IS NULL
BEGIN
 EXEC(N'ALTER TABLE dbo.Submissions ADD SenderPwz nvarchar(30) NULL;');
 IF COL_LENGTH('dbo.Submissions','Pwz') IS NOT NULL
    EXEC(N'UPDATE dbo.Submissions SET SenderPwz=Pwz WHERE Pwz IS NOT NULL;');
END;
IF COL_LENGTH('dbo.Submissions','ClinicalData') IS NULL ALTER TABLE dbo.Submissions ADD ClinicalData nvarchar(max) NULL;
COMMIT;
GO
SELECT TOP(20) [Sequence],PatientId,CreatedUtc,Status,ConsultationUpdatedUtc FROM dbo.Submissions ORDER BY [Sequence] DESC;
