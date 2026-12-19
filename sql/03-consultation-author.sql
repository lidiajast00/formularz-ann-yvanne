-- Kto napisał odpowiedź konsultacyjną: imię i nazwisko oraz e-mail osoby z personelu.
-- Uruchom raz w bazie Azure SQL (Query editor) PRZED wdrożeniem nowej wersji aplikacji.
-- Można uruchomić ponownie: dodaje tylko brakujące kolumny.
IF COL_LENGTH('dbo.Submissions','ConsultationAuthorName') IS NULL
    ALTER TABLE dbo.Submissions ADD ConsultationAuthorName nvarchar(200) NULL;
IF COL_LENGTH('dbo.Submissions','ConsultationAuthorEmail') IS NULL
    ALTER TABLE dbo.Submissions ADD ConsultationAuthorEmail nvarchar(200) NULL;

SELECT name, max_length FROM sys.columns
WHERE object_id = OBJECT_ID('dbo.Submissions') AND name LIKE 'ConsultationAuthor%';
