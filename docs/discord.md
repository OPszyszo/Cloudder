# Logowanie do Clouddera przez Discord

Przyciski **Discord** są już na stronach logowania i rejestracji. Potrzebujesz dostępu do panelu Discord Developer Portal i ustawień uwierzytelniania w projekcie Cloudder. Konfiguracja nie wymaga tworzenia bota ani zapraszania go na serwer.

## Ustaw powrót do Clouddera

W [Supabase → Authentication → URL Configuration](https://supabase.com/dashboard/project/tcvvmrrxsmrsludqyfhj/auth/url-configuration) ustaw **Site URL** na `https://cloudder.vercel.app`. W **Redirect URLs** dodaj każdy używany adres oddzielnie. Jeśli konfigurowałeś już drugiego dostawcę, wystarczy sprawdzić te ustawienia.

| Gdzie otwierasz Clouddera       | Adres po zalogowaniu                                                                   |
| ------------------------------- | -------------------------------------------------------------------------------------- |
| Strona na Vercel                | `https://cloudder.vercel.app/home`                                                     |
| Aplikacja Android               | `app.cloudder.android://auth/home`                                                     |
| Aplikacja Windows               | `cloudder://auth/home`                                                                 |
| Komputer podczas pracy lokalnej | `http://127.0.0.1:5173/home` lub `http://localhost:5173/home` zgodnie z paskiem adresu |

Dla łączenia kont dodaj też `/settings/account` dla każdej platformy. Zapisz zmiany. W środowisku produkcyjnym pozostaw tylko używane adresy. Jeśli korzystasz też z resetowania hasła przez e-mail, dodaj dla tych samych adresów ścieżkę `/reset-password` w miejsce `/home`.

Cloudder otwiera zgodę dostawcy w przeglądarce, także na Androidzie i Windowsie. Rozpocznij logowanie wewnątrz aplikacji; po zgodzie zaakceptuj otwarcie Clouddera, jeśli system o to poprosi. Po potwierdzeniu dostawca wraca do Supabase, a Supabase przekierowuje do Clouddera. Poniższy adres zwrotny jest wspólny dla wszystkich tych wersji, gdy łączysz się z projektem Cloudder w chmurze.

```text
https://tcvvmrrxsmrsludqyfhj.supabase.co/auth/v1/callback
```

## Utwórz aplikację na Discordzie

1. W [Discord Developer Portal](https://discord.com/developers/applications) wybierz **New Application**. Wpisz **Cloudder** i zatwierdź. Jeśli masz już aplikację przeznaczoną dla Clouddera, otwórz ją.
2. W produkcyjnym Cloudderze dostawca OAuth korzysta z aplikacji `1587931974268485826` (to osobna konfiguracja od Discord Rich Presence). Przejdź do **OAuth2**. W sekcji **Redirects** kliknij **Add Redirect**, wklej pełny adres z końcówką `/auth/v1/callback` z ramki powyżej i kliknij **Save Changes**.
3. W **OAuth2 → Client information** skopiuj **Client ID** oraz **Client Secret**. Jeśli panel proponuje tylko **Reset Secret**, użyj go dla nowo utworzonej aplikacji. W istniejącej aplikacji reset unieważni poprzedni sekret, więc wymaga aktualizacji jej pozostałych integracji.
4. Otwórz [Supabase → Authentication → Sign In / Providers](https://supabase.com/dashboard/project/tcvvmrrxsmrsludqyfhj/auth/providers). Wybierz **Discord** i włącz logowanie. Wklej **Client ID** i **Client Secret** w odpowiednie pola. Zapisz przyciskiem **Save**.

**Sekret przechowuj wyłącznie w konfiguracji dostawcy w Supabase.** Nie wklejaj go do repozytorium, ustawień Vite, APK ani wiadomości.

## Sprawdź logowanie

1. W osobnym oknie prywatnym otwórz [stronę logowania](https://cloudder.vercel.app/login) albo lokalny serwer i wybierz **Discord**.
2. Wybierz konto Discord z potwierdzonym adresem e-mail. Zatwierdź dostęp do podstawowych informacji o koncie i adresu e-mail. Dokończ cały proces w tej samej przeglądarce.
3. Po powrocie sprawdź widok **Home**, następnie **Settings → Account**. W panelu Supabase w **Authentication → Users** sprawdź powiązanie użytkownika z Discordem. Pierwsze logowanie nowej osoby tworzy prawdziwy profil, który liczy się do puli OG.
4. Na Androidzie rozpocznij test przyciskiem wewnątrz zainstalowanego APK. Po zatwierdzeniu wybierz otwarcie Clouddera, jeśli telefon o to poprosi.

## Jeśli pojawi się błąd

- **Invalid OAuth2 redirect_uri** zwykle oznacza różnicę w adresie zapisanym w Discordzie. Porównaj dokładnie protokół, identyfikator projektu i końcówkę `/callback`. Usuń ewentualny końcowy ukośnik.
- **Provider is not enabled** wymaga sprawdzenia przełącznika Discord w tym samym projekcie Supabase, do którego łączy się aplikacja.
- Jeśli wracasz na niewłaściwą stronę, sprawdź **Redirect URLs** w Supabase. Adres z `localhost` i adres z `127.0.0.1` to dwa osobne wpisy.
- Jeśli logowanie nie pobiera e-maila, potwierdź adres na koncie Discord i zaakceptuj wymagane uprawnienia. Informacje o problemach z wymianą kodu znajdziesz w **Supabase → Logs → Auth**.

[Instrukcja Supabase dla Discorda](https://supabase.com/docs/guides/auth/social-login/auth-discord) · [Dokumentacja Discord OAuth2](https://docs.discord.com/developers/topics/oauth2) · [Konfiguracja Google](google.md)
