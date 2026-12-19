CREATE TABLE IF NOT EXISTS Submissions(
 Sequence INTEGER PRIMARY KEY AUTOINCREMENT,
 Id TEXT NOT NULL UNIQUE,
 PatientId TEXT NOT NULL UNIQUE,
 FirstName TEXT NOT NULL, LastName TEXT NOT NULL, Phone TEXT NOT NULL, Email TEXT,
 Reason TEXT NOT NULL, Status TEXT NOT NULL, CreatedUtc TEXT NOT NULL,
 SenderFirst TEXT, SenderLast TEXT, SenderPwz TEXT, Description TEXT, Recipient TEXT, MailStatus TEXT,
 ClinicalData TEXT,
 LookupPasswordHash TEXT, LookupPasswordSalt TEXT, ConsultationResponse TEXT, ConsultationUpdatedUtc TEXT, ConsultationAuthorName TEXT, ConsultationAuthorEmail TEXT
);
CREATE INDEX IF NOT EXISTS IX_dev01_date ON Submissions(CreatedUtc DESC);
