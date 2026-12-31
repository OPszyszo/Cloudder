# Logowanie do Clouddera przez Google

Przyciski **Google** są już na stronach logowania i rejestracji. Przygotuj dostęp do Google Cloud oraz do ustawień logowania w Supabase. Cloudder używa logowania przez stronę Google w przeglądarce, również na Androidzie. Do tego przepływu wystarczy klient typu **Web application**.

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

## Skonfiguruj Google Auth Platform

1. Otwórz [Google Cloud Console](https://console.cloud.google.com/), wybierz swój projekt Clouddera albo utwórz nowy. Następnie przejdź do [Google Auth Platform](https://console.cloud.google.com/auth/overview). Przy pierwszym uruchomieniu wybierz **Get started**.
2. W **Branding** wpisz nazwę **Cloudder**, e-mail pomocy i kontakt do opiekuna aplikacji. Jeśli dodajesz linki do aplikacji, użyj [strony głównej](https://cloudder.vercel.app), [polityki prywatności](https://cloudder.vercel.app/privacy-policy) i [regulaminu](https://cloudder.vercel.app/terms). Przed publikacją spełnij ewentualne wymagania Google dotyczące potwierdzenia domeny i marki.
3. W [Audience](https://console.cloud.google.com/auth/audience) wybierz **External**, jeśli do aplikacji mają logować się osoby spoza Twojej organizacji. W trybie **Testing** dodaj konto testowe w **Test users**, jeśli panel pokazuje tę sekcję. Przed publicznym udostępnieniem sprawdź status publikacji i wybierz **Publish app**, gdy aplikacja jest gotowa.
4. W [Data Access](https://console.cloud.google.com/auth/scopes) sprawdź zakresy `openid`, `https://www.googleapis.com/auth/userinfo.email` oraz `https://www.googleapis.com/auth/userinfo.profile`. Cloudder nie potrzebuje dostępu do poczty ani Dysku.
5. Otwórz [Clients → Create client](https://console.cloud.google.com/auth/clients/create). Wybierz **Web application** i nazwij klienta np. **Cloudder Web**.
6. W **Authorized JavaScript origins** dodaj `https://cloudder.vercel.app`. Do testów możesz dodać osobno `http://localhost:5173` oraz `http://127.0.0.1:5173`. W tej sekcji wpisuje się sam adres serwera wraz z ewentualnym portem, bez ścieżki.
7. W **Authorized redirect URIs** wklej dokładnie adres Supabase z ramki powyżej, z końcówką `/auth/v1/callback`. Wybierz **Create**. Skopiuj **Client ID** i bezpiecznie zapisz **Client Secret** od razu po utworzeniu.
8. W [Supabase → Authentication → Sign In / Providers](https://supabase.com/dashboard/project/tcvvmrrxsmrsludqyfhj/auth/providers) wybierz **Google**. Włącz dostawcę. Wklej **Client ID** do pola identyfikatorów klienta i **Client Secret** do pola sekretu. Pozostaw sprawdzanie nonce włączone. Kliknij **Save**.

**Sekret klienta należy do konfiguracji dostawcy w Supabase.** Nie dodawaj go do kodu, plików Vite, repozytorium, APK ani wiadomości.

## Sprawdź logowanie

1. W osobnym oknie prywatnym otwórz [logowanie do Clouddera](https://cloudder.vercel.app/login) lub lokalną wersję i kliknij **Google**. Wybierz konto testowe i zatwierdź uprawnienia. Dokończ proces w tej samej przeglądarce.
2. Po powrocie do **Home** sprawdź adres w **Settings → Account**. W panelu Supabase w **Authentication → Users** sprawdź powiązanie konta z Google. Pierwsze logowanie nowej osoby tworzy prawdziwy profil i liczy się do puli OG.
3. Na Androidzie rozpocznij logowanie z poziomu zainstalowanej aplikacji. Google otworzy się w przeglądarce. Po zatwierdzeniu telefon powinien otworzyć Clouddera.

## Jeśli pojawi się błąd

- Przy **redirect_uri_mismatch** sprawdź pełny adres w **Authorized redirect URIs** wybranego klienta Google. Wartość musi zgadzać się znak w znak z adresem callback w Supabase.
- Przy **access_denied** sprawdź wybrane konto, **Audience**, listę użytkowników testowych i zasady organizacji Google Workspace.
- Przy **invalid_client** sprawdź, czy identyfikator i sekret pochodzą z tego samego klienta typu **Web application**.
- Jeśli zamiast aplikacji otwiera się strona, sprawdź w Supabase wpis `app.cloudder.android://auth/home`. Jeśli przycisk zgłasza wyłączonego dostawcę, sprawdź przełącznik Google oraz projekt wskazany w konfiguracji Clouddera.

[Instrukcja Supabase dla Google](https://supabase.com/docs/guides/auth/social-login/auth-google) · [Dokumentacja Google OAuth](https://developers.google.com/identity/protocols/oauth2/web-server) · [Konfiguracja Discorda](discord.md)
