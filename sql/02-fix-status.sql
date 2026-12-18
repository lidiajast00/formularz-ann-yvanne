-- Aktualizuje regułę CK_Submissions_Status, aby dopuszczała statusy używane w panelu (w tym Archiwalne).
-- Uruchom w bazie aplikacji dev01 (nie w master). Zgłoszenia nie są zmieniane ani usuwane.
SET XACT_ABORT ON;
IF OBJECT_ID(N'dbo.Submissions', N'U') IS NULL THROW 50000, 'Wybierz baze aplikacji.', 1;
SELECT definition AS PoprzedniaRegula FROM sys.check_constraints
 WHERE parent_object_id = OBJECT_ID(N'dbo.Submissions') AND name = N'CK_Submissions_Status';
BEGIN TRANSACTION;
IF OBJECT_ID(N'dbo.CK_Submissions_Status', N'C') IS NOT NULL
 ALTER TABLE dbo.Submissions DROP CONSTRAINT CK_Submissions_Status;
-- NOCHECK: starsze wpisy z innym statusem nie blokują aktualizacji; reguła obowiązuje dla nowych zmian.
ALTER TABLE dbo.Submissions WITH NOCHECK ADD CONSTRAINT CK_Submissions_Status
 CHECK (Status IN (N'Nowe', N'W trakcie', N'Obsłużone', N'Archiwalne'));
COMMIT;
SELECT Status, COUNT(*) AS Liczba FROM dbo.Submissions GROUP BY Status;
