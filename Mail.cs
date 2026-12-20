using System.Net;
using System.Net.Mail;

static class Notification
{
    public static bool Valid(string? address) =>
        !string.IsNullOrWhiteSpace(address) && address.Length<=200 &&
        !address.Any(char.IsControl) && MailAddress.TryCreate(address,out var parsed) &&
        parsed.Address == address && parsed.Host.Contains('.');
    public static bool Ready(IConfiguration cfg) =>
        !string.IsNullOrWhiteSpace(cfg["Mail:Host"]) && Valid(cfg["Mail:From"]) &&
        !string.IsNullOrWhiteSpace(cfg["Mail:User"]) && !string.IsNullOrWhiteSpace(cfg["Mail:Password"]) &&
        !string.IsNullOrWhiteSpace(cfg["Mail:Allowed"]);
    public static bool Allowed(IConfiguration cfg,string address) =>
        (cfg["Mail:Allowed"] ?? "").Split(';',StringSplitOptions.TrimEntries|StringSplitOptions.RemoveEmptyEntries)
        .Contains(address,StringComparer.OrdinalIgnoreCase);
    // Staff alert for every new submission. Deliberately carries no personal data:
    // only the number, the Polish local time and the reporting hospital.
    // Recipients: Mail:NotifyTo, addresses separated by commas or semicolons (editable without a code change).
    public static string[] StaffRecipients(IConfiguration cfg) =>
        (cfg["Mail:NotifyTo"] ?? "").Split(new[]{',',';',' ','\n','\r','\t'},StringSplitOptions.TrimEntries|StringSplitOptions.RemoveEmptyEntries)
        .Where(Valid).Distinct(StringComparer.OrdinalIgnoreCase).Take(50).ToArray();
    public static bool MailReady(IConfiguration cfg) =>
        !string.IsNullOrWhiteSpace(cfg["Mail:Host"]) && Valid(cfg["Mail:From"]) &&
        !string.IsNullOrWhiteSpace(cfg["Mail:User"]) && !string.IsNullOrWhiteSpace(cfg["Mail:Password"]);
    public static bool StaffAlertReady(IConfiguration cfg) => MailReady(cfg) && StaffRecipients(cfg).Length > 0;
    static DateTime PolishTime(DateTime createdUtc)
    {
        TimeZoneInfo zone;
        try { zone = TimeZoneInfo.FindSystemTimeZoneById("Europe/Warsaw"); } catch (Exception) { zone = TimeZoneInfo.Utc; }
        return TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(createdUtc, DateTimeKind.Utc), zone);
    }
    const string AutoNote = "Wiadomość wysłana automatycznie — nie odpowiadaj na nią.";
    static string Plain(string text) { var t = new string(text.Where(c => !char.IsControl(c)).ToArray()).Trim(); return t.Length == 0 ? "—" : t; }
    public static string StaffAlertBody(string number, DateTime createdUtc, string centre, string team)
    {
        var local = PolishTime(createdUtc);
        return string.Join("\r\n", new[]{
            $"Nowe zgłoszenie {team} {number} wpłynęło o {local:HH:mm} ({local:dd/MM/yyyy}) z ośrodka: {Plain(centre)}.",
            "",
            AutoNote
        });
    }
    // Confirmation for the reporter: no patient data and never the lookup password.
    public static string ConfirmationBody(string number, DateTime createdUtc, string centre, string team, Guid patientId, string statusUrl)
    {
        var local = PolishTime(createdUtc);
        return string.Join("\r\n", new[]{
            $"Zgłoszenie {team} {number} zostało przyjęte o {local:HH:mm} ({local:dd/MM/yyyy}) z ośrodka: {Plain(centre)}.",
            "",
            "Odpowiedź zespołu sprawdzisz na stronie „Sprawdź status konsultacji”:",
            statusUrl,
            $"GUID pacjenta: {patientId:D}",
            "Hasło ustawione w formularzu nie jest wysyłane e-mailem.",
            "",
            AutoNote
        });
    }
    // Statuses that send the reporter an email (the user chose: W trakcie and Obsłużone; not Nowe, not Archiwalne).
    public static readonly string[] ReporterStatuses = { "W trakcie", "Obsłużone" };
    public static string StatusChangeBody(string number, string team, string status, DateTime changedUtc, bool replyWaiting, Guid patientId, string statusUrl)
    {
        var local = PolishTime(changedUtc);
        return string.Join("\r\n", new[]{
            $"Status zgłoszenia {team} {number} zmienił się na: {status} ({local:HH:mm}, {local:dd/MM/yyyy}).",
            "",
            replyWaiting ? "Zespół wpisał odpowiedź — przeczytasz ją na stronie „Sprawdź status konsultacji”:"
                         : "Szczegóły sprawdzisz na stronie „Sprawdź status konsultacji”:",
            statusUrl,
            $"GUID pacjenta: {patientId:D}",
            "Do odczytu potrzebne jest też hasło ustawione w formularzu.",
            "",
            AutoNote
        });
    }
    public static async Task SendStatusChangeAsync(IConfiguration cfg, ILogger log, string to, string number, string team, string status, DateTime changedUtc, bool replyWaiting, Guid patientId, string statusUrl)
    {
        if (!MailReady(cfg) || !Valid(to)) return;
        try {
            using var mail=new MailMessage(cfg["Mail:From"]!, to, $"Zgłoszenie {team} {number}: {status}",
                StatusChangeBody(number, team, status, changedUtc, replyWaiting, patientId, statusUrl)){
                IsBodyHtml=false,BodyEncoding=System.Text.Encoding.UTF8,SubjectEncoding=System.Text.Encoding.UTF8
            };
            await SendOneAsync(cfg, mail);
            log.LogInformation("Status email sent for {Number}", number);
        } catch (Exception e) { log.LogWarning("Status email for {Number} not sent: {Error}", number, e.GetType().Name); }
    }
    static async Task SendOneAsync(IConfiguration cfg, MailMessage mail)
    {
        using var client=new SmtpClient(cfg["Mail:Host"]!,int.Parse(cfg["Mail:Port"]??"587")){
            EnableSsl=true,UseDefaultCredentials=false,
            Credentials=new NetworkCredential(cfg["Mail:User"],cfg["Mail:Password"])
        };
        using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(20));
        await client.SendMailAsync(mail,timeout.Token);
    }
    public static async Task SendConfirmationAsync(IConfiguration cfg, ILogger log, string to, string number, DateTime createdUtc, string centre, string team, Guid patientId, string statusUrl)
    {
        if (!MailReady(cfg) || !Valid(to)) return;
        try {
            using var mail=new MailMessage(cfg["Mail:From"]!, to, $"Potwierdzenie zgłoszenia {team} {number}",
                ConfirmationBody(number, createdUtc, centre, team, patientId, statusUrl)){
                IsBodyHtml=false,BodyEncoding=System.Text.Encoding.UTF8,SubjectEncoding=System.Text.Encoding.UTF8
            };
            await SendOneAsync(cfg, mail);
            log.LogInformation("Confirmation sent for {Number}", number);
        } catch (Exception e) { log.LogWarning("Confirmation for {Number} not sent: {Error}", number, e.GetType().Name); }
    }
    public static async Task SendStaffAlertAsync(IConfiguration cfg, ILogger log, string number, DateTime createdUtc, string centre, string team)
    {
        if (!StaffAlertReady(cfg)) return;
        try {
            using var mail=new MailMessage{
                From=new MailAddress(cfg["Mail:From"]!),
                Subject=$"Nowe zgłoszenie {team} {number}",
                Body=StaffAlertBody(number, createdUtc, centre, team),
                IsBodyHtml=false,BodyEncoding=System.Text.Encoding.UTF8,SubjectEncoding=System.Text.Encoding.UTF8
            };
            // Bcc: recipients do not see each other's addresses.
            foreach (var to in StaffRecipients(cfg)) mail.Bcc.Add(to);
            await SendOneAsync(cfg, mail);
            log.LogInformation("Staff alert sent for {Number}", number);
        } catch (Exception e) { log.LogWarning("Staff alert for {Number} not sent: {Error}", number, e.GetType().Name); }
    }
    public static async Task<string> SendAsync(IConfiguration cfg,string target,Submission entry)
    {
        if(!Ready(cfg)) return "Nie wysłano — brak konfiguracji SMTP.";
        if(!Allowed(cfg,target)) return "Nie wysłano — adres poza listą testową.";
        try {
            using var client=new SmtpClient(cfg["Mail:Host"]!,int.Parse(cfg["Mail:Port"]??"587")){
                EnableSsl=true,UseDefaultCredentials=false,
                Credentials=new NetworkCredential(cfg["Mail:User"],cfg["Mail:Password"])
            };
            var body = string.Join(Environment.NewLine, new[]{
                "DEMO — fikcyjne dane",
                $"Zgłoszenie: {entry.Number}",
                $"Utworzono: {entry.CreatedUtc.ToString("dd/MM/yyyy HH:mm:ss",System.Globalization.CultureInfo.InvariantCulture)} UTC",
                $"GUID pacjenta: {entry.PatientId}",
                $"Pacjent: {entry.FirstName} {entry.LastName}",
                $"Telefon: {(entry.Phone.Length==0 ? "—" : entry.Phone)}",
                $"E-mail pacjenta: {entry.Email ?? "—"}",
                string.IsNullOrEmpty(entry.Reason) ? "" : $"Rodzaj: {entry.Reason}",
                $"Wypełnia: {entry.SenderFirst} {entry.SenderLast}",
                string.IsNullOrEmpty(entry.SenderPwz) ? "" : $"PWZ: {entry.SenderPwz}",
                "Opis:",entry.Description??""
            });
            using var mail=new MailMessage(cfg["Mail:From"]!,target,$"dev01 | Test {entry.Number}",body){
                IsBodyHtml=false,BodyEncoding=System.Text.Encoding.UTF8,SubjectEncoding=System.Text.Encoding.UTF8
            };
            using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(15));
            await client.SendMailAsync(mail,timeout.Token);
            return "Serwer SMTP przyjął wiadomość.";
        } catch(Exception) { return "Brak potwierdzenia wysyłki SMTP."; }
    }
}
