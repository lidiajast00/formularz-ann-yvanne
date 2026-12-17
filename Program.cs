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

var builder = WebApplication.CreateBuilder(args);
// This is a local, synthetic-data prototype, not a production clinical system.
// Public hosting is opt-in (Portal__PublicHosting=true). The form is then open to anyone; the staff panel always needs the password.
var publicHosting = builder.Configuration.GetValue<bool>("Portal:PublicHosting");
if (!publicHosting && !builder.Environment.IsDevelopment())
    throw new InvalidOperationException("Set Portal__PublicHosting=true to host this prototype. See README.");
var password = builder.Configuration["Portal:DemoPassword"];
if (string.IsNullOrWhiteSpace(password) || password.Length < 5)
    throw new InvalidOperationException("Set Portal__DemoPassword (minimum 5 characters). See README.");
var sql = builder.Configuration.GetConnectionString("AzureSql");
var usingAzure = !string.IsNullOrWhiteSpace(sql);
var reasons = new[] { "A", "B", "C" };
var clinicalJson = new JsonSerializerOptions { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
var statuses = new[] { "Nowe", "W trakcie", "Obsłużone" };
// On Azure App Service only the HOME folder survives a new deployment.
var databasePath = "patient-demo.db";
if (builder.Configuration["WEBSITE_SITE_NAME"] is { Length: > 0 } && builder.Configuration["HOME"] is { Length: > 0 } home) {
    Directory.CreateDirectory(Path.Combine(home, "data"));
    databasePath = Path.Combine(home, "data", "patient-demo.db");
}
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = 65536);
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
app.Use(async (ctx, next) => {
    // Unless public hosting is switched on, reject any remote callers, including accidental hosting.
    if (!publicHosting && ctx.Connection.RemoteIpAddress is { } ip && !System.Net.IPAddress.IsLoopback(ip)) { ctx.Response.StatusCode = 403; return; }
    ctx.Response.Headers["Cache-Control"] = "no-store";
    ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
    ctx.Response.Headers["X-Frame-Options"] = "DENY";
    ctx.Response.Headers["Referrer-Policy"] = "no-referrer";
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

app.MapPost("/api/submissions", async (SubmissionInput input, PortalDb db, HttpContext ctx, IAntiforgery antiforgery) => {
    if (!await antiforgery.IsRequestValidAsync(ctx))
        return Results.BadRequest(new { message = "Odśwież formularz i spróbuj ponownie." });
    // Unidentified patient (NN): no personal data is required or stored.
    var unknown = input.UnknownPatient;
    var first = unknown ? "Pacjent" : input.FirstName?.Trim() ?? "";
    var last = unknown ? "NN" : input.LastName?.Trim() ?? "";
    var phone = unknown ? "" : input.Phone?.Trim() ?? "";
    var email = unknown ? "" : input.Email?.Trim() ?? "";
    if (first.Length is < 1 or > 100 || last.Length is < 1 or > 100 ||
        (phone.Length > 0 && !Regex.IsMatch(phone, @"^[+0-9 ()-]{6,25}$")) ||
        email.Length > 200 || (email.Length > 0 && !new EmailAddressAttribute().IsValid(email)) ||
        (!string.IsNullOrEmpty(input.Reason) && !reasons.Contains(input.Reason)) || !input.TestData)
        return Results.BadRequest(new { message = "Sprawdź dane i potwierdź, że są fikcyjne." });
    var senderFirst = input.SenderFirst?.Trim() ?? "";
    var senderLast = input.SenderLast?.Trim() ?? "";
    var description = input.Description?.Trim() ?? "";
    if (senderFirst.Length is < 1 or > 100 || senderLast.Length is < 1 or > 100 || description.Length is < 1 or > 4000)
        return Results.BadRequest(new { message = "Uzupełnij dane zgłaszającego i opis (do 4000 znaków)." });
    var senderPwz = input.SenderPwz?.Trim();
    if (senderPwz is { Length: > 30 } || (senderPwz?.Any(char.IsControl) ?? false))
        return Results.BadRequest(new { message = "Wpisz do 30 znaków w polu PWZ lub pozostaw je puste." });
    var lookupPassword = input.LookupPassword ?? "";
    if (lookupPassword.Length is < 6 or > 100)
        return Results.BadRequest(new { message = "Ustaw hasło dostępu do Intranetu (od 6 do 100 znaków)." });
    var (pwHash, pwSalt) = HashLookupPassword(lookupPassword);
    // Clinical answers are kept as one JSON document, because the PERT form is still changing.
    if (unknown) input.Clinical?.Remove("birthDate");
    var clinical = input.Clinical is { Count: > 0 } ? input.Clinical.ToJsonString(clinicalJson) : null;
    var target = input.Notify ? input.Recipient?.Trim() : null;
    if (input.Notify && !Notification.Valid(target))
        return Results.BadRequest(new { message = "Sprawdź adres e-mail osoby B." });
    if (input.Notify && !Notification.Ready(app.Configuration))
        return Results.BadRequest(new { message = "Uruchom aplikację z opcją -Gmail lub wyłącz wysyłkę." });
    if (input.Notify && !Notification.Allowed(app.Configuration, target!))
        return Results.BadRequest(new { message = "Adres osoby B nie znajduje się na liście testowej. Zmień adres lub odznacz powiadomienie." });

    var s = new Submission {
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
        MailStatus = input.Notify ? "Brak potwierdzenia wysyłki." : "Bez powiadomienia."
    };
    db.Submissions.Add(s);
    await db.SaveChangesAsync();
    if (input.Notify) {
        s.MailStatus = await Notification.SendAsync(app.Configuration, target!, s);
        try { await db.SaveChangesAsync(); }
        catch (DbUpdateException) { s.MailStatus += " Nie zapisano statusu poczty w panelu."; }
    }
    return Results.Created("/api/submissions", new { s.Number, s.PatientId, s.CreatedUtc, s.MailStatus });
}).RequireRateLimiting("submit");

// Administrator login (full access to all reported patients)
app.MapPost("/api/login", async (LoginInput input, HttpContext ctx, IAntiforgery antiforgery) => {
    if (!await antiforgery.IsRequestValidAsync(ctx))
        return Results.BadRequest(new { message = "Odśwież stronę." });
    var provided = SHA256.HashData(Encoding.UTF8.GetBytes(input.Password ?? ""));
    var expected = SHA256.HashData(Encoding.UTF8.GetBytes(password!));
    if (!CryptographicOperations.FixedTimeEquals(provided, expected))
        return Results.Unauthorized();
    var identity = new ClaimsIdentity(new[] {
        new Claim(ClaimTypes.Name, "demo-staff"),
        new Claim(ClaimTypes.Role, "Admin")
    }, CookieAuthenticationDefaults.AuthenticationScheme);
    await ctx.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, new ClaimsPrincipal(identity));
    return Results.Ok();
}).RequireRateLimiting("login");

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
                s.ConsultationUpdatedUtc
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
            s.ConsultationUpdatedUtc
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
    Results.Ok(await db.Submissions.AsNoTracking().OrderByDescending(s => s.CreatedUtc).Take(250).ToListAsync()))
    .RequireAuthorization("AdminOnly");

app.MapPatch("/api/staff/submissions/{id:guid}", async (Guid id, StatusInput input, PortalDb db, HttpContext ctx, IAntiforgery antiforgery) => {
    if (!await antiforgery.IsRequestValidAsync(ctx) || !statuses.Contains(input.Status)) return Results.BadRequest();
    var s = await db.Submissions.SingleOrDefaultAsync(x => x.Id == id);
    if (s is null) return Results.NotFound();
    s.Status = input.Status!;
    try { await db.SaveChangesAsync(); }
    catch (DbUpdateException e) {
        app.Logger.LogError(e, "Status update rejected by the database.");
        return Results.Json(new { message = "Baza danych odrzuciła ten status. Uruchom skrypt sql/02-fix-status.sql." }, statusCode: 409);
    }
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
    if (!string.IsNullOrEmpty(input.Status))
        s.Status = input.Status;

    try {
        await db.SaveChangesAsync();
    }
    catch (DbUpdateException e) {
        app.Logger.LogError(e, "Failed to save consultation response.");
        return Results.Json(new { message = "Nie udało się zapisać odpowiedzi w bazie danych." }, statusCode: 500);
    }
    return Results.Ok(new { s.Id, s.Status, s.ConsultationResponse, s.ConsultationUpdatedUtc });
}).RequireAuthorization("AdminOnly");

if (!publicHosting) app.Run("http://127.0.0.1:5080");
else if (builder.Configuration["PORT"] is { Length: > 0 } port) app.Run($"http://*:{port}");
else app.Run();

record SubmissionInput(string? FirstName, string? LastName, string? Phone, string? Email, string? Reason, bool TestData, string? SenderFirst, string? SenderLast, string? SenderPwz, string? Description, bool Notify, string? Recipient, string? LookupPassword, bool UnknownPatient = false, JsonObject? Clinical = null);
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
