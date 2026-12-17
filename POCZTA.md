# Gmail w trybie demo
Włącz weryfikację dwuetapową na swoim koncie testowym. Wygeneruj hasło aplikacji dev01 na https://myaccount.google.com/apppasswords, jeśli konto udostępnia tę opcję. Nie wpisuj zwykłego hasła konta. Nie zapisuj sekretów w plikach.

    powershell -NoProfile -File .\Start-Demo.ps1 -Gmail

Podaj lokalne hasło panelu, adres nadawcy, dozwolony adres testowy osoby B (kilka oddziel średnikiem) oraz hasło aplikacji Google. Dla pierwszego testu możesz podać własny adres jako odbiorcę. Po zaznaczeniu opcji wysyłki w formularzu wpisz jeden dozwolony adres. Aplikacja używa smtp.gmail.com, port 587, STARTTLS. Wiadomość tekstowa zawiera cały opis i dane formularza poza samym technicznym potwierdzeniem testu. Używaj tylko fikcyjnych danych i skrzynek testowych pod swoją kontrolą. Gmail przechowuje kopie wiadomości. Wysyłka nie daje adresatowi dostępu do panelu.

Najpierw następuje zapis w bazie, potem jedna próba powiadomienia. Wynik widać w potwierdzeniu i szczegółach pod nazwiskiem pacjenta. Akceptacja przez SMTP nie gwarantuje doręczenia. Brak potwierdzenia nie oznacza, że należy ponownie dodawać pacjenta. Bez -Gmail można zapisywać zgłoszenia, wysyłka jest wyłączona.
