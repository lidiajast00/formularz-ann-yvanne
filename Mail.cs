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
