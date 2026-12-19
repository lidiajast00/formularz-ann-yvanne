using Microsoft.EntityFrameworkCore;

static class LocalSchema {
    public static async Task Prepare(PortalDb db,string root) {
        await db.Database.OpenConnectionAsync();
        var conn=db.Database.GetDbConnection();
        using var tx=conn.BeginTransaction();
        using var cmd=conn.CreateCommand();
        cmd.Transaction=tx;
        var columns=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        cmd.CommandText="PRAGMA table_info(Submissions)";
        using(var reader=await cmd.ExecuteReaderAsync()){
            while(await reader.ReadAsync()) columns.Add(reader.GetString(1));
        }
        var migrate=columns.Count>0 && !columns.Contains("Sequence");
        if(migrate){
            cmd.CommandText="ALTER TABLE Submissions RENAME TO LegacySubmissions_v02";
            await cmd.ExecuteNonQueryAsync();
        }
        cmd.CommandText=await File.ReadAllTextAsync(Path.Combine(root,"sql","local.sql"));
        await cmd.ExecuteNonQueryAsync();
        if(migrate){
            var extras=new[]{"SenderFirst","SenderLast","Description","Recipient","MailStatus"};
            var fields=string.Join(",",extras.Select(x=>columns.Contains(x)?x:"NULL"));
            cmd.CommandText=$"""
                INSERT INTO Submissions(Id,PatientId,FirstName,LastName,Phone,Email,Reason,Status,CreatedUtc,SenderFirst,SenderLast,Description,Recipient,MailStatus,SenderPwz)
                SELECT Id,upper(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-8'||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6))),
                FirstName,LastName,Phone,Email,Reason,Status,CreatedUtc,{fields},{(columns.Contains("Pwz") ? "Pwz" : "NULL")}
                FROM LegacySubmissions_v02 ORDER BY CreatedUtc,Id;
                """;
            await cmd.ExecuteNonQueryAsync();
        }
        if(columns.Contains("Sequence") && !columns.Contains("SenderPwz")){
            cmd.CommandText="ALTER TABLE Submissions ADD COLUMN SenderPwz TEXT NULL";
            await cmd.ExecuteNonQueryAsync();
        }
        if(columns.Contains("Sequence") && !columns.Contains("ClinicalData")){
            cmd.CommandText="ALTER TABLE Submissions ADD COLUMN ClinicalData TEXT NULL";
            await cmd.ExecuteNonQueryAsync();
        }
        var newColumns = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
            ["LookupPasswordHash"] = "TEXT NULL",
            ["LookupPasswordSalt"] = "TEXT NULL",
            ["ConsultationResponse"] = "TEXT NULL",
            ["ConsultationUpdatedUtc"] = "TEXT NULL",
            ["ConsultationAuthorName"] = "TEXT NULL",
            ["ConsultationAuthorEmail"] = "TEXT NULL"
        };
        if (columns.Contains("Sequence")) {
            foreach (var (col, ddl) in newColumns) {
                if (!columns.Contains(col)) {
                    cmd.CommandText = $"ALTER TABLE Submissions ADD COLUMN {col} {ddl};";
                    await cmd.ExecuteNonQueryAsync();
                }
            }
        }
        tx.Commit();
        await db.Database.CloseConnectionAsync();
    }
}
