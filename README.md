# dev01 0.3.2 lokalny prototyp
 Otwórz PowerShell w Projects\dev01.
 
    dotnet build
    powershell -NoProfile -File .\Start-Demo.ps1

Otwórz http://127.0.0.1:5080/ i http://127.0.0.1:5080/staff.html na tym samym komputerze. Hasło z pliku appsettings.Development.json (a gdy go brak: ustawiane przy starcie) dotyczy wspólnego panelu demonstracyjnego. Formularz jest dostępny bez logowania. Nie wystawiaj tej wersji w sieci ani przez tunel. Pięć znaków wystarcza tylko do tej demonstracji.

## Dane
Domyślnie SQLite w patient-demo.db. Tabela Submissions powstaje przy pierwszym uruchomieniu. Stare wpisy po aktualizacji są kopiowane w transakcji do nowej tabeli, z zachowaniem identyfikatora zgłoszenia i daty. Archiwalna tabela LegacySubmissions_v02 pozostaje w pliku lokalnym. Historyczne dane w niej pozostają, ale aplikacja ich nie wyświetla. PWZ osoby wypełniającej jest opcjonalny. Brak połączenia z NIL. Pusty numer jest zapisywany jako NULL. Podany numer jest widoczny w szczegółach i dołączany do wybranej kopii e-mail. Starszy numer z wersji 0.2 przenosimy do SenderPwz. Plik sql/empty-demo.sqlite to osobna, pusta baza poglądowa. Nie zastępuj nim patient-demo.db.

Każde nowe zgłoszenie tworzy osobny wpis pacjenta. Nie łączymy osób po imieniu i nazwisku. PatientId jest GUID pacjenta, Id to wewnętrzny GUID zgłoszenia. Sequence jest automatycznie nadawanym numerem, prezentowanym jako ZG-000001. Numery są unikalne w obrębie jednej bazy, mogą mieć przerwy. CreatedUtc jest czasem utworzenia nadanym przez aplikację w UTC, wyświetlanym w panelu w czasie lokalnym. Odpowiedzi z formularza PERT są zapisywane jako JSON w kolumnie ClinicalData i widoczne w panelu po rozwinięciu szczegółów zgłoszenia. Istniejąca baza SQLite jest uzupełniana o tę kolumnę przy starcie, a w SQL Server / Azure SQL trzeba ponownie wykonać sql/01-create-test-schema.sql. Adres e-mail pacjenta jest niezależny od adresu odbiorcy powiadomienia.

## SQL Server / Azure SQL
SSMS jest klientem. Jeśli masz już osobną bazę testową Azure SQL, otwórz ją w SSMS i wykonaj sql/01-create-test-schema.sql. Skrypt tworzy lub rozszerza dbo.Submissions. Jeśli korzystasz z lokalnego silnika SQL Server, możesz najpierw utworzyć bazę skryptem sql/00-local-server.sql. Ten skrypt nie dotyczy Azure. Dla Azure utwórz bazę dev01 w portalu w swojej subskrypcji, sprawdzając koszty, region oraz limity. Schemat nie przenosi danych z SQLite. Aplikacji przydziel tylko SELECT, INSERT i UPDATE do dbo.Submissions. Kontem Entra z odpowiednimi uprawnieniami uruchom z PowerShell:

    $env:ConnectionStrings__AzureSql = 'Server=tcp:TWOJ-SERWER.database.windows.net,1433;Database=dev01;Authentication=Active Directory Interactive;User Id=TWOJ-EMAIL;Encrypt=True;TrustServerCertificate=False;Connection Timeout=30;'
    powershell -NoProfile -File .\Start-Demo.ps1 -UseAzureSql -Gmail

Lokalny SQL Server Express z Windows Authentication (wyłącznie test na tym samym komputerze, dostosuj nazwę instancji):

    $env:ConnectionStrings__AzureSql = 'Server=.\SQLEXPRESS;Database=dev01;Integrated Security=True;Encrypt=True;TrustServerCertificate=True;'
    powershell -NoProfile -File .\Start-Demo.ps1 -UseAzureSql

Przełącznik -UseAzureSql wybiera sterownik SQL Server. Bez niego aplikacja używa SQLite. Nie podawaj hasła w czacie. Przy wersji testowej kontroluj ostrzeżenia poleceniem dotnet list package --vulnerable --include-transitive. Nie wdrażaj przed usunięciem ostrzeżeń, weryfikacją bezpieczeństwa, uprawnień, audytu i wymagań ochrony danych.

## Hosting testowy w Azure App Service
Domyślnie aplikacja działa tylko lokalnie. Na stronie w Azure formularze i sprawdzanie statusu są otwarte dla każdego, kto ma link, a panel personelu otwiera się tylko po zalogowaniu kontem Microsoft z listy personelu.

Ustaw w App Service (Settings > Environment variables):

- Portal__PublicHosting = true
- Portal__StaffAccounts = adresy kont Microsoft personelu, oddzielone przecinkami, np. `anna@szpital.pl, jan@szpital.pl` (zamiast adresu można wpisać Object ID konta)

Włącz logowanie Microsoft (Settings > Authentication):

- Identity provider: Microsoft
- Restrict access: **Allow unauthenticated access**. Przy „Require authentication” logowania wymagałyby też formularze.
- Unauthenticated requests: HTTP 302 lub 401 — przy dozwolonym dostępie anonimowym nie ma znaczenia

Aplikacja ufa danym logowania tylko wtedy, gdy App Service authentication jest włączone (WEBSITE_AUTH_ENABLED). Jeśli je wyłączysz, panel personelu jest zamknięty dla wszystkich. Hasło Portal__DemoPassword działa tylko na własnym komputerze.

### Powiadomienie e-mail o nowym zgłoszeniu
Po zapisaniu każdego zgłoszenia aplikacja wysyła personelowi krótką wiadomość, bez danych osobowych:
„Nowe zgłoszenie PERT ID-000020 wpłynęło o 12:05 (20/12/2026) z ośrodka: …” (albo „Shock Team”). Godzina jest czasu polskiego.
Adresaci są w ukrytej kopii (nie widzą siebie nawzajem). Wysyłka idzie w tle: zgłaszający nie czeka,
a nieudana wysyłka nie blokuje zapisu (ślad w logu aplikacji).

Ustaw w App Service (Settings > Environment variables):

- Mail__Host = smtp.gmail.com
- Mail__Port = 587
- Mail__From = perttestowy@gmail.com
- Mail__User = perttestowy@gmail.com
- Mail__Password = **hasło aplikacji** Google (16 znaków, z https://myaccount.google.com/apppasswords; wymaga weryfikacji dwuetapowej). Zwykłe hasło konta Gmail nie działa przez SMTP.
- Mail__NotifyTo = adresy odbiorców, oddzielone przecinkami, np. `ann1201dc@gmail.com, jan@szpital.pl`. Zmiana listy nie wymaga zmiany kodu.

Jeśli zgłaszający wpisze opcjonalny „E-mail kontaktowy”, dostaje potwierdzenie: numer, PERT/Shock Team,
godzinę, ośrodek, link do „Sprawdź status konsultacji” i GUID pacjenta. Bez danych pacjenta i bez hasła.

Gdy personel zmieni status na „W trakcie” albo „Obsłużone”, zgłaszający (jeśli podał e-mail) dostaje
wiadomość: numer, PERT/Shock Team, nowy status i godzinę, link do „Sprawdź status konsultacji” oraz
informację, czy czeka odpowiedź zespołu. Bez treści odpowiedzi. „Nowe” i „Archiwalne” nie wysyłają nic.

Bez Mail__NotifyTo personel nie dostaje powiadomień (potwierdzenia nadal działają). Bez hasła poczta jest wyłączona. Nie zapisuj hasła w plikach ani w repozytorium.

Włącz HTTPS Only i uruchom jedną instancję. Bez ConnectionStrings__AzureSql baza SQLite powstaje w katalogu HOME/data, który zostaje po kolejnym wdrożeniu. Tylko dane fikcyjne.
