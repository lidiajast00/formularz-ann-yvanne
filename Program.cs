using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;

static (string Hash, string Salt) HashLookupPassword(string password) {
    var salt = RandomNumberGenerator.GetBytes(16);
    var hash = Rfc2898DeriveBytes.Pbkdf2(Encoding.UTF8.GetBytes(password), salt, 100_000, HashAlgorithmName.SHA256, 32);
    return (Convert.ToBase64String(hash), Convert.ToBase64String(salt));
}

static bool VerifyLookupPassword(string password, string? hashB64, string? saltB64) {
    if (string.IsNullOrEmpty(hashB64) || string.IsNullOrEmpty(saltB64)) return false;
    try {
        var expected = Convert.FromBase64String(hashB64);
        var salt = Convert.FromBase64String(saltB64);
        var actual = Rfc2898DeriveBytes.Pbkdf2(Encoding.UTF8.GetBytes(password), salt, 100_000, HashAlgorithmName.SHA256, expected.Length);
        return CryptographicOperations.FixedTimeEquals(actual, expected);
    }
    catch (FormatException) {
        return false;
    }
}

static List<Guid> GetAllowedPatientIds(ClaimsPrincipal user) {
    var ids = new List<Guid>();
    foreach (var claim in user.FindAll("AllowedPatientId")) {
        if (Guid.TryParse(claim.Value, out var g) && !ids.Contains(g))
            ids.Add(g);
    }
    return ids;
}

const int MaxFilesPerSubmission = 5;
const long MaxFileBytes = 10 * 1024 * 1024;
const long MaxTotalUploadBytes = 20 * 1024 * 1024;
const long MaxMultipartBodyBytes = 25 * 1024 * 1024;

var allowedAttachmentExtensions = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase) {
    [".pdf"] = "application/pdf",
    [".jpg"] = "image/jpeg",
    [".jpeg"] = "image/jpeg",
    [".png"] = "image/png",
    [".webp"] = "image/webp",
    [".heic"] = "image/heic",
    [".doc"] = "application/msword",
    [".docx"] = "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    [".xls"] = "application/vnd.ms-excel",
    [".xlsx"] = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    [".txt"] = "text/plain",
    [".csv"] = "text/csv",
    [".rtf"] = "application/rtf",
    [".dcm"] = "application/dicom",
    [".dicom"] = "application/dicom",
    [".zip"] = "application/zip"
};

static string SanitizeAttachmentName(string? rawName, string ext) {
    var baseName = Path.GetFileName(rawName?.Trim() ?? "");
    var clean = new string(baseName.Where(ch => !char.IsControl(ch) && ch != '/' && ch != '\\' && ch != ':' && ch != '*' && ch != '?' && ch != '"' && ch != '<' && ch != '>' && ch != '|').ToArray()).Trim();
    if (string.IsNullOrWhiteSpace(clean)) clean = "zalacznik" + ext;
    if (clean.Length > 160) {
        var stem = Path.GetFileNameWithoutExtension(clean);
        var maxStem = Math.Max(1, 160 - ext.Length);
        clean = stem[..Math.Min(stem.Length, maxStem)] + ext;
    }
    return clean;
}

var builder = WebApplication.CreateBuilder(args);
// This is a local, synthetic-data prototype, not a production clinical system.
// Public hosting is opt-in (Portal__PublicHosting=true). The forms and the status check are then open to anyone.
// Staff panel: on the hosted site only Microsoft accounts on the Portal__StaffAccounts list (App Service authentication);
// on a local computer the Portal__DemoPassword password.
var publicHosting = builder.Configuration.GetValue<bool>("Portal:PublicHosting");
if (!publicHosting && !builder.Environment.IsDevelopment())
    throw new InvalidOperationException("Set Portal__PublicHosting=true to host this prototype. See README.");
var password = builder.Configuration["Portal:DemoPassword"];
if (!publicHosting && (string.IsNullOrWhiteSpace(password) || password.Length < 5))
    throw new InvalidOperationException("Set Portal__DemoPassword (minimum 5 characters). See README.");
// App Service sets WEBSITE_AUTH_ENABLED=True when its authentication is on. Only then does it remove any
// X-MS-CLIENT-PRINCIPAL-* headers a visitor sends and add its own, so only then are those headers trusted.
var easyAuthOn = string.Equals(builder.Configuration["WEBSITE_AUTH_ENABLED"], "True", StringComparison.OrdinalIgnoreCase);
var staffAccounts = (builder.Configuration["Portal:StaffAccounts"] ?? "")
    .Split(new[] { ',', ';', ' ', '\n', '\r', '\t' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
    .Select(x => x.ToLowerInvariant()).ToHashSet();
var sql = builder.Configuration.GetConnectionString("AzureSql");
var usingAzure = !string.IsNullOrWhiteSpace(sql);
var reasons = new[] { "PERT", "Wstrząs kardiogenny", "A", "B", "C" };
var clinicalJson = new JsonSerializerOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
var statuses = new[] { "Nowe", "W trakcie", "Obsłużone", "Archiwalne" };
// On Azure App Service only the HOME folder survives a new deployment.
var databasePath = "patient-demo.db";
var attachmentsDir = Path.GetFullPath(Path.Combine(builder.Environment.ContentRootPath, "data", "attachments"));
if (builder.Configuration["WEBSITE_SITE_NAME"] is { Length: > 0 } && builder.Configuration["HOME"] is { Length: > 0 } home) {
    Directory.CreateDirectory(Path.Combine(home, "data"));
    databasePath = Path.Combine(home, "data", "patient-demo.db");
    attachmentsDir = Path.GetFullPath(Path.Combine(home, "data", "attachments"));
}
Directory.CreateDirectory(attachmentsDir);
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = MaxMultipartBodyBytes);
builder.Services.Configure<FormOptions>(o => {
    o.MultipartBodyLengthLimit = MaxMultipartBodyBytes;
    o.ValueLengthLimit = 256 * 1024;
});
builder.Services.AddDbContext<PortalDb>(o => {
    if (usingAzure) o.UseSqlServer(sql!, x => x.EnableRetryOnFailure());
    else o.UseSqlite($"Data Source={databasePath}");
});
builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(o => {
    o.Cookie.Name = "dev01.DemoSession";
    o.Cookie.HttpOnly = true;
    o.Cookie.SameSite = SameSiteMode.Strict;
    o.Cookie.SecurePolicy = publicHosting ? CookieSecurePolicy.Always : CookieSecurePolicy.SameAsRequest;
    o.ExpireTimeSpan = TimeSpan.FromMinutes(30);
    o.SlidingExpiration = false;
    o.Events.OnRedirectToLogin = ctx => { ctx.Response.StatusCode = 401; return Task.CompletedTask; };
    o.Events.OnRedirectToAccessDenied = ctx => { ctx.Response.StatusCode = 403; return Task.CompletedTask; };
});
builder.Services.AddAuthorizationBuilder()
    .AddPolicy("AdminOnly", p => p.RequireRole("Admin"))
    .AddPolicy("IntranetAccess", p => p.RequireRole("Admin", "Reporter"));
builder.Services.AddAntiforgery(o => { o.HeaderName = "X-CSRF-TOKEN"; o.Cookie.SameSite = SameSiteMode.Strict; if (publicHosting) o.Cookie.SecurePolicy = CookieSecurePolicy.Always; });
if (publicHosting) {
    // The app sits behind one hosting proxy: take the visitor address and HTTPS flag only from the entry that proxy added.
    builder.Services.Configure<ForwardedHeadersOptions>(o => {
        o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
        o.ForwardLimit = 1; o.KnownIPNetworks.Clear(); o.KnownProxies.Clear();
    });
    builder.Services.AddHttpsRedirection(o => o.HttpsPort = 443);
}
builder.Services.AddRateLimiter(o => {
    o.RejectionStatusCode = 429;
    o.AddPolicy("submit", ctx => RateLimitPartition.GetFixedWindowLimiter(ctx.Connection.RemoteIpAddress?.ToString() ?? "local", _ => new FixedWindowRateLimiterOptions { PermitLimit = 12, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    o.AddPolicy("login", ctx => RateLimitPartition.GetFixedWindowLimiter(ctx.Connection.RemoteIpAddress?.ToString() ?? "local", _ => new FixedWindowRateLimiterOptions { PermitLimit = 5, Window = TimeSpan.FromMinutes(5), QueueLimit = 0 }));
    o.AddPolicy("intranet", ctx => RateLimitPartition.GetFixedWindowLimiter(ctx.Connection.RemoteIpAddress?.ToString() ?? "local", _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
});
var app = builder.Build();
using (var scope = app.Services.CreateScope()) {
    var db = scope.ServiceProvider.GetRequiredService<PortalDb>();
    if (!usingAzure) await LocalSchema.Prepare(db, app.Environment.ContentRootPath);
    else if (!await db.Database.CanConnectAsync()) throw new InvalidOperationException("Cannot connect to test Azure SQL database.");
}
if (publicHosting) { app.UseForwardedHeaders(); app.UseHsts(); app.UseHttpsRedirection(); }
// Portal:CanonicalHost (e.g. ikkuck.azurewebsites.net): page requests that arrive on any other address
// (the old app's address) are sent there. API calls are not redirected, so a form opened on the old
// address before the move still saves instead of failing.
var canonicalHost = (app.Configuration["Portal:CanonicalHost"] ?? "").Trim().ToLowerInvariant();
if (publicHosting && Regex.IsMatch(canonicalHost, @"^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$")) {
    app.Use(async (ctx, next) => {
        var host = ctx.Request.Host.Host.ToLowerInvariant();
        if (host != canonicalHost && (HttpMethods.IsGet(ctx.Request.Method) || HttpMethods.IsHead(ctx.Request.Method)) &&
            !ctx.Request.Path.StartsWithSegments("/api")) {
            ctx.Response.Redirect($"https://{canonicalHost}{ctx.Request.PathBase}{ctx.Request.Path}{ctx.Request.QueryString}", permanent: true);
            return;
        }
        await next();
    });
}
app.Use(async (ctx, next) => {
    // Unless public hosting is switched on, reject any remote callers, including accidental hosting.
    if (!publicHosting && ctx.Connection.RemoteIpAddress is { } ip && !System.Net.IPAddress.IsLoopback(ip)) { ctx.Response.StatusCode = 403; return; }
    ctx.Response.Headers["Cache-Control"] = "no-store";
    ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
    ctx.Response.Headers["X-Frame-Options"] = "DENY";
    // same-origin, not no-referrer: App Service authentication refuses a signed-in POST that carries no Referer
    // (its protection against forged requests). Other sites still receive no referrer.
    ctx.Response.Headers["Referrer-Policy"] = "same-origin";
    ctx.Response.Headers["Content-Security-Policy"] = "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
    await next();
});
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseRouting();
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/api/csrf", (HttpContext ctx, IAntiforgery antiforgery) =>
    Results.Ok(new { token = antiforgery.GetAndStoreTokens(ctx).RequestToken }));

app.MapGet("/api/mail-mode", () =>
    Results.Ok(new { enabled = Notification.Ready(app.Configuration) }));

var submitJsonOptions = new JsonSerializerOptions { PropertyNameCaseInsensitive = true };

app.MapPost("/api/submissions", async (PortalDb db, HttpContext ctx, IAntiforgery antiforgery) => {
    if (!await antiforgery.IsRequestValidAsync(ctx))
        return Results.BadRequest(new { message = "Odśwież formularz i spróbuj ponownie." });

    SubmissionInput? input;
    var uploadedFiles = new List<IFormFile>();

    if (ctx.Request.HasFormContentType) {
        IFormCollection form;
        try {
            form = await ctx.Request.ReadFormAsync();
        }
        catch (Exception ex) when (ex is BadHttpRequestException or InvalidDataException) {
            return Results.Json(new { message = "Załączniki przekraczają maksymalny dopuszczalny rozmiar (łącznie 20 MB)." }, statusCode: 413);
        }
        var payload = form["payload"].ToString();
        if (string.IsNullOrWhiteSpace(payload))
            return Results.BadRequest(new { message = "Brak danych formularza." });
        try {
            input = JsonSerializer.Deserialize<SubmissionInput>(payload, submitJsonOptions);
        }
        catch (JsonException) {
            return Results.BadRequest(new { message = "Nieprawidłowy format danych formularza." });
        }
        foreach (var file in form.Files) {
            if (file.Length > 0 || !string.IsNullOrWhiteSpace(file.FileName))
                uploadedFiles.Add(file);
        }
    } else {
        if (ctx.Request.ContentLength is > 256 * 1024)
            return Results.Json(new { message = "Zbyt duży rozmiar żądania." }, statusCode: 413);
        try {
            input = await ctx.Request.ReadFromJsonAsync<SubmissionInput>(submitJsonOptions);
        }
        catch (JsonException) {
            return Results.BadRequest(new { message = "Nieprawidłowy format danych formularza." });
        }
    }

    if (input is null)
        return Results.BadRequest(new { message = "Brak danych formularza." });

    // Validate attachments before touching the database or disk
    if (uploadedFiles.Count > MaxFilesPerSubmission)
        return Results.BadRequest(new { message = $"Możesz dodać maksymalnie {MaxFilesPerSubmission} plików." });
    long totalUploadBytes = 0;
    var validatedFiles = new List<(IFormFile File, string SafeName, string ContentType)>();
    foreach (var file in uploadedFiles) {
        if (file.Length <= 0)
            return Results.BadRequest(new { message = $"Plik „{file.FileName}” jest pusty." });
        if (file.Length > MaxFileBytes)
            return Results.BadRequest(new { message = $"Plik „{file.FileName}” przekracza limit 10 MB." });
        totalUploadBytes += file.Length;
        if (totalUploadBytes > MaxTotalUploadBytes)
            return Results.BadRequest(new { message = "Łączny rozmiar załączników nie może przekraczać 20 MB." });
        var ext = Path.GetExtension(file.FileName ?? "");
        if (string.IsNullOrEmpty(ext) || !allowedAttachmentExtensions.TryGetValue(ext, out var safeMime))
            return Results.BadRequest(new { message = $"Nieobsługiwany typ pliku: „{file.FileName}”. Dozwolone: PDF, JPG, PNG, WEBP, HEIC, DOC/DOCX, XLS/XLSX, TXT, CSV, RTF, DICOM, ZIP." });
        validatedFiles.Add((file, SanitizeAttachmentName(file.FileName, ext.ToLowerInvariant()), safeMime));
    }

    // Unidentified patient (NN): no personal data is required or stored.
    var unknown = input.UnknownPatient;
    // Only the patient's initials are stored (FirstName column; LastName stays empty), never the full name.
    // An older cached form may still send first and last name: keep only their first letters.
    var initials = (input.Initials ?? "").Trim().ToUpperInvariant();
    if (initials.Length == 0 && !unknown)
        initials = string.Join("", new[] { input.FirstName, input.LastName }
            .Select(n => n?.Trim() ?? "").Where(n => n.Length > 0 && char.IsLetter(n[0])).Select(n => char.ToUpperInvariant(n[0]) + "."));
    if (!unknown && !Regex.IsMatch(initials, @"^(?=.*\p{L})(?!.*\p{L}{3})[\p{L}. -]{1,10}$"))
        return Results.BadRequest(new { message = "Wpisz inicjały pacjenta (np. J.K.), nie pełne imię i nazwisko." });
    var first = unknown ? "Pacjent" : initials;
    var last = unknown ? "NN" : "";
    var phone = ""; // The patient's phone number is no longer collected; ignore it even if an old cached form sends it.
    var email = unknown ? "" : input.Email?.Trim() ?? "";
    if (first.Length is < 1 or > 100 || last.Length > 100 ||
        (phone.Length > 0 && !Regex.IsMatch(phone, @"^[+0-9 ()-]{6,25}$")) ||
        email.Length > 200 || (email.Length > 0 && !new EmailAddressAttribute().IsValid(email)) ||
        (!string.IsNullOrEmpty(input.Reason) && !reasons.Contains(input.Reason)) || !input.TestData)
        return Results.BadRequest(new { message = "Sprawdź dane i potwierdź, że są fikcyjne." });
    var senderFirst = input.SenderFirst?.Trim() ?? "";
    var senderLast = input.SenderLast?.Trim() ?? "";
    var description = input.Description?.Trim() ?? "";
    if (senderFirst.Length is < 1 or > 100 || senderLast.Length is < 1 or > 100 || description.Length is < 1 or > 4000)
        return Results.BadRequest(new { message = "Uzupełnij dane zgłaszającego i opis (do 4000 znaków)." });
    string ClinicalText(string key) => input.Clinical?[key] is JsonValue v && v.TryGetValue<string>(out var t) ? t.Trim() : "";
    var senderCentre = ClinicalText("senderCentre");
    var senderPhone = ClinicalText("senderPhone");
    if (senderCentre.Length is < 1 or > 200 || !Regex.IsMatch(senderPhone, @"^[+0-9 ()-]{6,30}$"))
        return Results.BadRequest(new { message = "Uzupełnij imię, nazwisko, ośrodek i telefon kontaktowy." });
    var senderEmail = ClinicalText("senderEmail");
    if (senderEmail.Length > 0 && !Notification.Valid(senderEmail))
        return Results.BadRequest(new { message = "Sprawdź adres e-mail kontaktowy albo zostaw to pole puste." });
    var team = ClinicalText("formType") == "SHOCK" ? "Shock Team" : "PERT";
    var confirm = senderEmail.Length > 0 && Notification.MailReady(app.Configuration);
    var senderPwz = input.SenderPwz?.Trim();
    if (senderPwz is { Length: > 30 } || (senderPwz?.Any(char.IsControl) ?? false))
        return Results.BadRequest(new { message = "Wpisz do 30 znaków w polu PWZ lub pozostaw je puste." });
    var lookupPassword = input.LookupPassword ?? "";
    if (lookupPassword.Length is < 6 or > 100)
        return Results.BadRequest(new { message = "Ustaw hasło dostępu do Intranetu (od 6 do 100 znaków)." });
    var (pwHash, pwSalt) = HashLookupPassword(lookupPassword);
    var target = input.Notify ? input.Recipient?.Trim() : null;
    if (input.Notify && !Notification.Valid(target))
        return Results.BadRequest(new { message = "Sprawdź adres e-mail osoby B." });
    if (input.Notify && !Notification.Ready(app.Configuration))
        return Results.BadRequest(new { message = "Uruchom aplikację z opcją -Gmail lub wyłącz wysyłkę." });
    if (input.Notify && !Notification.Allowed(app.Configuration, target!))
        return Results.BadRequest(new { message = "Adres osoby B nie znajduje się na liście testowej. Zmień adres lub odznacz powiadomienie." });

    var submissionId = Guid.NewGuid();
    var clinicalObj = input.Clinical is { Count: > 0 } ? input.Clinical : new JsonObject();
    if (unknown) clinicalObj.Remove("birthDate");
    clinicalObj.Remove("pesel"); // PESEL is no longer collected; drop it even if an old cached form sends it
    // Strip any client-supplied attachments metadata; only server-verified uploads are recorded
    clinicalObj.Remove("attachments");

    var savedMeta = new List<object>();
    string? subAttachDir = null;
    if (validatedFiles.Count > 0) {
        subAttachDir = Path.Combine(attachmentsDir, submissionId.ToString("D"));
        Directory.CreateDirectory(subAttachDir);
        var attArray = new JsonArray();
        try {
            foreach (var (file, safeName, safeMime) in validatedFiles) {
                var attId = Guid.NewGuid();
                var destPath = Path.Combine(subAttachDir, attId.ToString("D") + ".bin");
                await using (var fs = new FileStream(destPath, FileMode.CreateNew, FileAccess.Write, FileShare.None)) {
                    await file.CopyToAsync(fs);
                }
                attArray.Add(new JsonObject {
                    ["id"] = attId.ToString("D"),
                    ["fileName"] = safeName,
                    ["contentType"] = safeMime,
                    ["sizeBytes"] = file.Length
                });
                savedMeta.Add(new { id = attId.ToString("D"), fileName = safeName, contentType = safeMime, sizeBytes = file.Length });
            }
        }
        catch {
            try { if (Directory.Exists(subAttachDir)) Directory.Delete(subAttachDir, true); } catch { }
            return Results.Json(new { message = "Nie udało się zapisać załącznika na serwerze." }, statusCode: 500);
        }
        clinicalObj["attachments"] = attArray;
    }

    var clinical = clinicalObj.Count > 0 ? clinicalObj.ToJsonString(clinicalJson) : null;

    var s = new Submission {
        Id = submissionId,
        FirstName = first,
        LastName = last,
        Phone = phone,
        Email = email.Length == 0 ? null : email,
        Reason = input.Reason ?? "",
        Status = statuses[0],
        CreatedUtc = DateTime.UtcNow,
        SenderFirst = senderFirst,
        SenderLast = senderLast,
        SenderPwz = string.IsNullOrEmpty(senderPwz) ? null : senderPwz,
        Description = description,
        Recipient = target,
        ClinicalData = clinical,
        LookupPasswordHash = pwHash,
        LookupPasswordSalt = pwSalt,
        MailStatus = input.Notify ? "Brak potwierdzenia wysyłki."
            : confirm ? $"Potwierdzenie zostanie wysłane na adres {senderEmail}."
            : senderEmail.Length > 0 ? "Nie wysłano potwierdzenia — poczta jest wyłączona."
            : "Bez potwierdzenia e-mail."
    };
    db.Submissions.Add(s);
    try {
        await db.SaveChangesAsync();
    }
    catch {
        if (subAttachDir is not null) {
            try { if (Directory.Exists(subAttachDir)) Directory.Delete(subAttachDir, true); } catch { }
        }
        throw;
    }
    // Staff alert (number, time, hospital only). Sent in the background so the reporter does not wait for SMTP.
    if (Notification.StaffAlertReady(app.Configuration)) {
        var (alertNumber, alertTime) = (s.Number, s.CreatedUtc);
        _ = Task.Run(() => Notification.SendStaffAlertAsync(app.Configuration, app.Logger, alertNumber, alertTime, senderCentre, team));
    }
    // Confirmation for the reporter (number, team, time, hospital, patient GUID; no patient data, no password).
    if (confirm) {
        var (num, time, pid) = (s.Number, s.CreatedUtc, s.PatientId);
        var statusUrl = $"{ctx.Request.Scheme}://{ctx.Request.Host}/intranet.html";
        _ = Task.Run(() => Notification.SendConfirmationAsync(app.Configuration, app.Logger, senderEmail, num, time, senderCentre, team, pid, statusUrl));
    }
    if (input.Notify) {
        s.MailStatus = await Notification.SendAsync(app.Configuration, target!, s);
        try { await db.SaveChangesAsync(); }
        catch (DbUpdateException) { s.MailStatus += " Nie zapisano statusu poczty w panelu."; }
    }
    return Results.Created("/api/submissions", new { s.Number, s.PatientId, s.CreatedUtc, s.MailStatus, attachments = savedMeta });
}).RequireRateLimiting("submit");

// RLS-protected attachment download (Admin: any submission; Reporter: only unlocked PatientIds)
app.MapGet("/api/submissions/{patientId:guid}/attachments/{attachmentId:guid}", async (Guid patientId, Guid attachmentId, PortalDb db, HttpContext ctx) => {
    if (!ctx.User.IsInRole("Admin")) {
        var allowed = GetAllowedPatientIds(ctx.User);
        if (!allowed.Contains(patientId))
            return Results.Forbid();
    }
    var s = await db.Submissions.AsNoTracking().SingleOrDefaultAsync(x => x.PatientId == patientId);
    if (s is null || string.IsNullOrWhiteSpace(s.ClinicalData))
        return Results.NotFound();

    string? fileName = null;
    string? contentType = null;
    try {
        var node = JsonNode.Parse(s.ClinicalData)?.AsObject();
        if (node?["attachments"] is JsonArray arr) {
            foreach (var item in arr) {
                if (item is JsonObject obj &&
                    Guid.TryParse(obj["id"]?.GetValue<string>(), out var id) &&
                    id == attachmentId) {
                    fileName = obj["fileName"]?.GetValue<string>();
                    contentType = obj["contentType"]?.GetValue<string>();
                    break;
                }
            }
        }
    }
    catch (JsonException) {
        return Results.NotFound();
    }

    if (string.IsNullOrWhiteSpace(fileName))
        return Results.NotFound();

    var path = Path.Combine(attachmentsDir, s.Id.ToString("D"), attachmentId.ToString("D") + ".bin");
    if (!File.Exists(path))
        return Results.NotFound();

    var safeMime = string.IsNullOrWhiteSpace(contentType) ? "application/octet-stream" : contentType;
    return Results.File(path, contentType: safeMime, fileDownloadName: fileName);
}).RequireAuthorization("IntranetAccess");

// Administrator login (full access to all reported patients)
app.MapPost("/api/login", async (LoginInput input, HttpContext ctx, IAntiforgery antiforgery) => {
    if (publicHosting)
        return Results.NotFound(new { message = "Zaloguj się kontem Microsoft." });
    if (!await antiforgery.IsRequestValidAsync(ctx))
        return Results.BadRequest(new { message = "Odśwież stronę." });
    var provided = SHA256.HashData(Encoding.UTF8.GetBytes(input.Password ?? ""));
    var expected = SHA256.HashData(Encoding.UTF8.GetBytes(password!));
    if (!CryptographicOperations.FixedTimeEquals(provided, expected))
        return Results.Unauthorized();
    var identity = new ClaimsIdentity(new[] {
        new Claim(ClaimTypes.Name, "demo-staff"),
        new Claim("display_name", "Personel (logowanie hasłem)"),
        new Claim(ClaimTypes.Role, "Admin")
    }, CookieAuthenticationDefaults.AuthenticationScheme);
    await ctx.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, new ClaimsPrincipal(identity));
    return Results.Ok();
}).RequireRateLimiting("login");

// How staff sign in here, and who is signed in now.
app.MapGet("/api/staff/auth-mode", (HttpContext ctx) => Results.Ok(new {
    mode = publicHosting ? "microsoft" : "password",
    ready = !publicHosting || (easyAuthOn && staffAccounts.Count > 0),
    user = ctx.User.IsInRole("Admin") ? ctx.User.Identity?.Name : null,
    displayName = ctx.User.IsInRole("Admin") ? ctx.User.FindFirst("display_name")?.Value : null
}));

// Microsoft sign-in for staff (hosted site). App Service authentication signs the person in at /.auth/login/aad
// and sends them back here; the panel opens only for accounts on the Portal__StaffAccounts list.
app.MapGet("/api/staff/microsoft-signin", async (HttpContext ctx) => {
    if (!publicHosting) return Results.NotFound();
    if (!easyAuthOn || staffAccounts.Count == 0) return Results.Redirect("/staff.html?blad=konfiguracja");
    var idp = ctx.Request.Headers["X-MS-CLIENT-PRINCIPAL-IDP"].ToString();
    var name = ctx.Request.Headers["X-MS-CLIENT-PRINCIPAL-NAME"].ToString().Trim();
    var objectId = ctx.Request.Headers["X-MS-CLIENT-PRINCIPAL-ID"].ToString().Trim();
    if (name.Length == 0 && objectId.Length == 0)
        return Results.Redirect("/.auth/login/aad?post_login_redirect_uri=/api/staff/microsoft-signin");
    var microsoft = idp is "aad" or "azureactivedirectory";
    if (!microsoft || !(staffAccounts.Contains(name.ToLowerInvariant()) || (objectId.Length > 0 && staffAccounts.Contains(objectId.ToLowerInvariant())))) {
        app.Logger.LogWarning("Staff panel refused for a Microsoft account that is not on Portal__StaffAccounts.");
        return Results.Redirect("/staff.html?blad=brak-dostepu");
    }
    var displayName = MicrosoftDisplayName(ctx.Request.Headers["X-MS-CLIENT-PRINCIPAL"].ToString());
    var identity = new ClaimsIdentity(new[] {
        new Claim(ClaimTypes.Name, name.Length > 0 ? name : objectId),
        new Claim("display_name", displayName ?? (name.Length > 0 ? name : objectId)),
        new Claim(ClaimTypes.Role, "Admin")
    }, CookieAuthenticationDefaults.AuthenticationScheme);
    await ctx.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, new ClaimsPrincipal(identity));
    return Results.Redirect("/staff.html");
});

// Intranet RLS login for reportees (restricted explicitly to unlocked PatientId GUIDs)
app.MapPost("/api/intranet/login", async (IntranetLoginInput input, PortalDb db, HttpContext ctx, IAntiforgery antiforgery) => {
    if (!await antiforgery.IsRequestValidAsync(ctx))
        return Results.BadRequest(new { message = "Odśwież stronę i spróbuj ponownie." });
    if (!Guid.TryParse(input.PatientId?.Trim(), out var pid) || string.IsNullOrWhiteSpace(input.Password))
        return Results.Json(new { message = "Nieprawidłowy GUID pacjenta lub hasło." }, statusCode: 401);

    var sub = await db.Submissions.AsNoTracking().SingleOrDefaultAsync(x => x.PatientId == pid);
    if (sub is null || !VerifyLookupPassword(input.Password, sub.LookupPasswordHash, sub.LookupPasswordSalt))
        return Results.Json(new { message = "Nieprawidłowy GUID pacjenta lub hasło." }, statusCode: 401);

    var allowed = ctx.User.IsInRole("Reporter") ? GetAllowedPatientIds(ctx.User) : new List<Guid>();
    if (!allowed.Contains(pid)) {
        if (allowed.Count >= 25)
            return Results.BadRequest(new { message = "Osiągnięto limit 25 zgłoszeń w jednej sesji. Wyloguj się, aby odblokować kolejne." });
        allowed.Add(pid);
    }

    var claims = new List<Claim> {
        new(ClaimTypes.Name, "intranet-reporter"),
        new(ClaimTypes.Role, "Reporter")
    };
    foreach (var id in allowed)
        claims.Add(new Claim("AllowedPatientId", id.ToString("D")));

    var identity = new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme);
    await ctx.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, new ClaimsPrincipal(identity));
    return Results.Ok(new { sub.Number, sub.PatientId, unlockedCount = allowed.Count });
}).RequireRateLimiting("intranet");

// Unlock an additional PatientId GUID within an active Reporter Intranet session
app.MapPost("/api/intranet/unlock", async (IntranetLoginInput input, PortalDb db, HttpContext ctx, IAntiforgery antiforgery) => {
    if (!await antiforgery.IsRequestValidAsync(ctx))
        return Results.BadRequest(new { message = "Odśwież stronę i spróbuj ponownie." });
    if (ctx.User.IsInRole("Admin"))
        return Results.Ok(new { message = "Administrator widzi wszystkie zgłoszenia." });
    if (!Guid.TryParse(input.PatientId?.Trim(), out var pid) || string.IsNullOrWhiteSpace(input.Password))
        return Results.Json(new { message = "Nieprawidłowy GUID pacjenta lub hasło." }, statusCode: 401);

    var sub = await db.Submissions.AsNoTracking().SingleOrDefaultAsync(x => x.PatientId == pid);
    if (sub is null || !VerifyLookupPassword(input.Password, sub.LookupPasswordHash, sub.LookupPasswordSalt))
        return Results.Json(new { message = "Nieprawidłowy GUID pacjenta lub hasło." }, statusCode: 401);

    var allowed = GetAllowedPatientIds(ctx.User);
    if (!allowed.Contains(pid)) {
        if (allowed.Count >= 25)
            return Results.BadRequest(new { message = "Osiągnięto limit 25 zgłoszeń w jednej sesji." });
        allowed.Add(pid);
    }

    var claims = new List<Claim> {
        new(ClaimTypes.Name, "intranet-reporter"),
        new(ClaimTypes.Role, "Reporter")
    };
    foreach (var id in allowed)
        claims.Add(new Claim("AllowedPatientId", id.ToString("D")));

    var identity = new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme);
    await ctx.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, new ClaimsPrincipal(identity));
    return Results.Ok(new { sub.Number, sub.PatientId, unlockedCount = allowed.Count });
}).RequireAuthorization("IntranetAccess").RequireRateLimiting("intranet");

// Row-Level Security (RLS) Intranet feed: Admins see all cases; Reporters see ONLY their unlocked GUIDs (read-only)
app.MapGet("/api/intranet/cases", async (PortalDb db, HttpContext ctx) => {
    if (ctx.User.IsInRole("Admin")) {
        var all = await db.Submissions.AsNoTracking()
            .OrderByDescending(s => s.CreatedUtc)
            .Take(250)
            .Select(s => new {
                s.Id,
                s.Sequence,
                Number = $"ID-{s.Sequence:D6}",
                s.PatientId,
                s.FirstName,
                s.LastName,
                s.Phone,
                s.Email,
                s.Reason,
                s.Status,
                s.CreatedUtc,
                s.SenderFirst,
                s.SenderLast,
                s.SenderPwz,
                s.Description,
                s.Recipient,
                s.MailStatus,
                s.ClinicalData,
                s.ConsultationResponse,
                s.ConsultationUpdatedUtc,
                s.ConsultationAuthorName
            })
            .ToListAsync();
        return Results.Ok(new { role = "Admin", cases = all });
    }

    var allowed = GetAllowedPatientIds(ctx.User);
    if (allowed.Count == 0)
        return Results.Ok(new { role = "Reporter", cases = Array.Empty<object>() });

    var own = await db.Submissions.AsNoTracking()
        .Where(s => allowed.Contains(s.PatientId))
        .OrderByDescending(s => s.CreatedUtc)
        .Select(s => new {
            s.Sequence,
            Number = $"ID-{s.Sequence:D6}",
            s.PatientId,
            s.FirstName,
            s.LastName,
            s.Phone,
            s.Email,
            s.Reason,
            s.Status,
            s.CreatedUtc,
            s.SenderFirst,
            s.SenderLast,
            s.SenderPwz,
            s.Description,
            s.Recipient,
            s.MailStatus,
            s.ClinicalData,
            s.ConsultationResponse,
            s.ConsultationUpdatedUtc,
            s.ConsultationAuthorName
        })
        .ToListAsync();
    return Results.Ok(new { role = "Reporter", cases = own });
}).RequireAuthorization("IntranetAccess");

app.MapPost("/api/logout", async (HttpContext ctx, IAntiforgery antiforgery) => {
    if (!await antiforgery.IsRequestValidAsync(ctx)) return Results.BadRequest();
    await ctx.SignOutAsync();
    return Results.Ok();
}).RequireAuthorization();

// Administrator-only endpoints (Reporters receive 403 Forbidden)
app.MapGet("/api/staff/submissions", async (PortalDb db) =>
    Results.Ok(await db.Submissions.AsNoTracking().OrderBy(s => s.Status == "Archiwalne" ? 1 : 0).ThenByDescending(s => s.CreatedUtc).Take(500).ToListAsync()))
    .RequireAuthorization("AdminOnly");

app.MapPatch("/api/staff/submissions/{id:guid}", async (Guid id, StatusInput input, PortalDb db, HttpContext ctx, IAntiforgery antiforgery) => {
    if (!await antiforgery.IsRequestValidAsync(ctx) || !statuses.Contains(input.Status)) return Results.BadRequest();
    var s = await db.Submissions.SingleOrDefaultAsync(x => x.Id == id);
    if (s is null) return Results.NotFound();
    var oldStatus = s.Status;
    s.Status = input.Status!;
    try { await db.SaveChangesAsync(); }
    catch (DbUpdateException e) {
        app.Logger.LogError(e, "Status update rejected by the database.");
        return Results.Json(new { message = "Baza danych odrzuciła ten status. Uruchom skrypt sql/02-fix-status.sql." }, statusCode: 409);
    }
    NotifyReporterOfStatus(s, oldStatus, ctx);
    return Results.Ok(s);
}).RequireAuthorization("AdminOnly");

app.MapPut("/api/staff/submissions/{id:guid}/consultation", async (Guid id, ConsultationInput input, PortalDb db, HttpContext ctx, IAntiforgery antiforgery) => {
    if (!await antiforgery.IsRequestValidAsync(ctx))
        return Results.BadRequest(new { message = "Odśwież panel i spróbuj ponownie." });
    var text = input.ConsultationResponse?.Trim();
    if (text is { Length: > 8000 })
        return Results.BadRequest(new { message = "Treść odpowiedzi może mieć maksymalnie 8000 znaków." });
    if (!string.IsNullOrEmpty(input.Status) && !statuses.Contains(input.Status))
        return Results.BadRequest(new { message = "Nieprawidłowy status zgłoszenia." });
    var s = await db.Submissions.SingleOrDefaultAsync(x => x.Id == id);
    if (s is null) return Results.NotFound();

    s.ConsultationResponse = string.IsNullOrEmpty(text) ? null : text;
    s.ConsultationUpdatedUtc = string.IsNullOrEmpty(text) ? null : DateTime.UtcNow;
    var authorEmail = ctx.User.Identity?.Name;
    var authorName = ctx.User.FindFirst("display_name")?.Value ?? authorEmail;
    s.ConsultationAuthorName = string.IsNullOrEmpty(text) ? null : Shorten(authorName, 200);
    s.ConsultationAuthorEmail = string.IsNullOrEmpty(text) || authorEmail is null or "demo-staff" ? null : Shorten(authorEmail, 200);
    var previousStatus = s.Status;
    if (!string.IsNullOrEmpty(input.Status))
        s.Status = input.Status;

    try {
        await db.SaveChangesAsync();
    }
    catch (DbUpdateException e) {
        app.Logger.LogError(e, "Failed to save consultation response.");
        return Results.Json(new { message = "Nie udało się zapisać odpowiedzi w bazie danych." }, statusCode: 500);
    }
    NotifyReporterOfStatus(s, previousStatus, ctx);
    return Results.Ok(new { s.Id, s.Status, s.ConsultationResponse, s.ConsultationUpdatedUtc, s.ConsultationAuthorName, s.ConsultationAuthorEmail });
}).RequireAuthorization("AdminOnly");

// Email to the reporter ("E-mail kontaktowy") when the status changes to W trakcie or Obsłużone.
// No patient data and no reply text: only number, team, new status, whether a reply is waiting, and the status page link.
void NotifyReporterOfStatus(Submission s, string oldStatus, HttpContext ctx)
{
    if (s.Status == oldStatus || !Notification.ReporterStatuses.Contains(s.Status) || !Notification.MailReady(app.Configuration)) return;
    string email = "", team = "PERT";
    try {
        var c = string.IsNullOrWhiteSpace(s.ClinicalData) ? null : JsonNode.Parse(s.ClinicalData) as JsonObject;
        if (c?["senderEmail"] is JsonValue e && e.TryGetValue<string>(out var v)) email = v.Trim();
        if (c?["formType"] is JsonValue f && f.TryGetValue<string>(out var t) && t == "SHOCK") team = "Shock Team";
    } catch (JsonException) { return; }
    if (!Notification.Valid(email)) return;
    var (number, status, pid, reply) = (s.Number, s.Status, s.PatientId, !string.IsNullOrEmpty(s.ConsultationResponse));
    var statusUrl = $"{ctx.Request.Scheme}://{ctx.Request.Host}/intranet.html";
    _ = Task.Run(() => Notification.SendStatusChangeAsync(app.Configuration, app.Logger, email, number, team, status, DateTime.UtcNow, reply, pid, statusUrl));
}

if (!publicHosting) app.Run("http://127.0.0.1:5080");
else if (builder.Configuration["PORT"] is { Length: > 0 } port) app.Run($"http://*:{port}");
else app.Run();

// The person's name from App Service authentication's X-MS-CLIENT-PRINCIPAL header (Base64 JSON with the sign-in claims).
static string? MicrosoftDisplayName(string principalB64) {
    if (string.IsNullOrWhiteSpace(principalB64)) return null;
    try {
        var doc = JsonNode.Parse(Encoding.UTF8.GetString(Convert.FromBase64String(principalB64)));
        foreach (var claim in doc?["claims"]?.AsArray() ?? new JsonArray())
            if (claim?["typ"]?.GetValue<string>() == "name" && claim["val"]?.GetValue<string>() is { Length: > 0 } v
                && !v.Any(char.IsControl))
                return Shorten(v.Trim(), 120);
    } catch (Exception e) when (e is FormatException or JsonException or InvalidOperationException) { }
    return null;
}
static string? Shorten(string? value, int max) => value is null ? null : value.Length <= max ? value : value[..max];

record SubmissionInput(string? FirstName, string? LastName, string? Phone, string? Email, string? Reason, bool TestData, string? SenderFirst, string? SenderLast, string? SenderPwz, string? Description, bool Notify, string? Recipient, string? LookupPassword, bool UnknownPatient = false, JsonObject? Clinical = null, string? Initials = null);
record IntranetLoginInput(string? PatientId, string? Password);
record ConsultationInput(string? ConsultationResponse, string? Status = null);
record LoginInput(string? Password);
record StatusInput(string? Status);

class Submission {
    [Key] public long Sequence { get; set; }
    public Guid PatientId { get; set; } = Guid.NewGuid();
    [System.ComponentModel.DataAnnotations.Schema.NotMapped]
    public string Number => $"ID-{Sequence:D6}";
    [MaxLength(100)] public string? SenderFirst { get; set; }
    [MaxLength(100)] public string? SenderLast { get; set; }
    [MaxLength(30)] public string? SenderPwz { get; set; }
    [MaxLength(4000)] public string? Description { get; set; }
    [MaxLength(200)] public string? Recipient { get; set; }
    public string? ClinicalData { get; set; }
    [JsonIgnore][MaxLength(200)] public string? LookupPasswordHash { get; set; }
    [JsonIgnore][MaxLength(100)] public string? LookupPasswordSalt { get; set; }
    public string? ConsultationResponse { get; set; }
    public DateTime? ConsultationUpdatedUtc { get; set; }
    [MaxLength(200)] public string? ConsultationAuthorName { get; set; }
    [MaxLength(200)] public string? ConsultationAuthorEmail { get; set; }
    [MaxLength(120)] public string? MailStatus { get; set; }
    public Guid Id { get; set; } = Guid.NewGuid();
    [MaxLength(100)] public string FirstName { get; set; } = "";
    [MaxLength(100)] public string LastName { get; set; } = "";
    [MaxLength(25)] public string Phone { get; set; } = "";
    [MaxLength(200)] public string? Email { get; set; }
    [MaxLength(50)] public string Reason { get; set; } = "";
    [MaxLength(20)] public string Status { get; set; } = "Nowe";
    public DateTime CreatedUtc { get; set; }
}

class PortalDb(DbContextOptions<PortalDb> options) : DbContext(options) {
    public DbSet<Submission> Submissions => Set<Submission>();
}
