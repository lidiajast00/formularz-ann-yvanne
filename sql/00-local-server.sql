-- Local SQL Server only, requires database creation privileges.
IF SERVERPROPERTY('EngineEdition') = 5 THROW 50000, 'Create Azure resources separately.', 1;
IF DB_ID(N'dev01') IS NULL EXEC(N'CREATE DATABASE [dev01]');
GO
-- Select dev01 in SSMS, then execute 01-create-test-schema.sql.
