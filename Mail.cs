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
    public static bool StaffAlertReady(IConfiguration cfg) =>
        !string.IsNullOrWhiteSpace(cfg["Mail:Host"]) && Valid(cfg["Mail:From"]) &&
        !string.IsNullOrWhiteSpace(cfg["Mail:User"]) && !string.IsNullOrWhiteSpace(cfg["Mail:Password"]) &&
        StaffRecipients(cfg).Length > 0;
    public static string StaffAlertBody(string number, DateTime createdUtc, string centre)
    {
        TimeZoneInfo zone;
        try { zone = TimeZoneInfo.FindSystemTimeZoneById("Europe/Warsaw"); } catch (Exception) { zone = TimeZoneInfo.Utc; }
        var local = TimeZoneInfo.ConvertTimeFromUtc(DateTime.SpecifyKind(createdUtc, DateTimeKind.Utc), zone);
        var hospital = new string(centre.Where(c => !char.IsControl(c)).ToArray()).Trim();
        return $"Nowe zgłoszenie {number} wpłynęło o {local:HH:mm} ({local:dd/MM/yyyy}) z ośrodka: {(hospital.Length == 0 ? "—" : hospital)}.";
    }
    public static async Task SendStaffAlertAsync(IConfiguration cfg, ILogger log, string number, DateTime createdUtc, string centre)
    {
        if (!StaffAlertReady(cfg)) return;
        try {
            using var client=new SmtpClient(cfg["Mail:Host"]!,int.Parse(cfg["Mail:Port"]??"587")){
                EnableSsl=true,UseDefaultCredentials=false,
                Credentials=new NetworkCredential(cfg["Mail:User"],cfg["Mail:Password"])
            };
            using var mail=new MailMessage{
                From=new MailAddress(cfg["Mail:From"]!),
                Subject=$"Nowe zgłoszenie {number}",
                Body=StaffAlertBody(number, createdUtc, centre),
                IsBodyHtml=false,BodyEncoding=System.Text.Encoding.UTF8,SubjectEncoding=System.Text.Encoding.UTF8
            };
            // Bcc: recipients do not see each other's addresses.
            foreach (var to in StaffRecipients(cfg)) mail.Bcc.Add(to);
            using var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(20));
            await client.SendMailAsync(mail,timeout.Token);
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
