# Łączenie kont Google i Discord

W **Settings → Account → Connected accounts** użytkownik może połączyć Google i Discord z aktualnym kontem Clouddera, sprawdzić status oraz odłączyć dostawcę. To samo konto i profil pozostają na stronie, Windowsie i Androidzie. Ostatniej metody logowania nie można odłączyć.

## Konfiguracja projektu Supabase

W projekcie `tcvvmrrxsmrsludqyfhj` otwórz **Authentication → Sign In / Providers** i włącz **Allow manual linking**. Włączenie samych dostawców Google i Discord nie włącza ręcznego łączenia kont.

W projekcie produkcyjnym ręczne łączenie i adresy powrotu strony, Androida oraz Windowsa zostały włączone 31 grudnia 2026 r. Ustawienia w pliku `supabase/config.jsonc` nie aktualizują automatycznie konfiguracji hostowanej.

W **Authentication → URL Configuration → Redirect URLs** zachowaj obecne wpisy i dodaj:

```text
https://cloudder.vercel.app/settings/account
app.cloudder.android://auth/settings/account
cloudder://auth/home
cloudder://auth/reset-password
cloudder://auth/settings/account
```

Do lokalnych testów dodaj osobno `http://127.0.0.1:5173/settings/account` i `http://localhost:5173/settings/account`. Nie zmieniaj adresu callback dostawców: nadal wskazuje na `https://tcvvmrrxsmrsludqyfhj.supabase.co/auth/v1/callback`.

Frontend korzysta z `linkIdentity()` dla zalogowanej osoby, odczytuje aktualne powiązania przez `getUserIdentities()` i odłącza je przez `unlinkIdentity()`. Przepływ używa PKCE. Na Androidzie i Windowsie zgoda otwiera się w przeglądarce, a wynik wraca do ustawień aplikacji przez jej protokół. Nie są potrzebne żadne sekrety w kodzie klienta.

Logowanie trzeba rozpocząć przyciskiem wewnątrz aplikacji, aby jej pamięć przechowała weryfikator PKCE. Po zgodzie należy zaakceptować otwarcie Clouddera, jeśli system pyta. Linku zwrotnego z kodem nie należy kopiować między przeglądarką a aplikacją. Windows wymaga zainstalowania aktualnego instalatora rejestrującego protokół `cloudder://`.

## Sprawdzenie

Zaloguj się kontem testowym, otwórz ustawienia i wybierz **Connect**. Po zgodzie u dostawcy powinieneś wrócić do **Connected accounts**, zobaczyć **Connected** i powiązany adres. Następnie sprawdź **Disconnect** oraz blokadę ostatniej metody. Konto dostawcy przypisane do innego profilu nie zostanie automatycznie przeniesione.

Testy przeglądarkowe wykonują te operacje na fikcyjnych danych i nie tworzą kont produkcyjnych. Rzeczywista zgoda OAuth wymaga testu zalogowaną osobą.

[Dokumentacja Supabase](https://supabase.com/docs/guides/auth/auth-identity-linking)
