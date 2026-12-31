# Cloudder 1.1 — funkcje społecznościowe i prywatność

Aktualizacja rozszerza istniejący frontend React i backend Supabase. Interfejs pozostaje po angielsku. Strona, Windows i Android korzystają z tego samego profilu i uprawnień.

## Funkcje

- **Post options → Pin to profile / Unpin from profile**: jeden przypięty własny post. Klucz główny na użytkowniku wymusza limit również przy równoległych żądaniach. Inny przypięty post jest zastępowany. Usunięcie posta usuwa przypięcie przez klucz obcy.
- **Hashtagi**: przycisk obserwowania na stronie wyników #hashtag, licznik i sekcja **Followed hashtags** w Discover. Kanał /hashtags uwzględnia uprawnienia do prywatnych postów.
- **Suggested for you**: najwyżej cztery ostatnio utworzone dostępne konta. Bez śledzenia aktywności, bez kont zablokowanych, obserwowanych i z oczekującym zaproszeniem. **Not interested** ukrywa propozycję.
- **Settings → Privacy → Hidden Words**: maksymalnie 100 słów lub fraz, dopasowanie bez rozróżniania wielkości liter, usuwanie, czas 24 godzin albo bezterminowo. Można zastąpić zawartość komunikatem lub zwinąć cały wpis i ręcznie go ujawnić. Oryginalna treść pozostaje bez zmian.
- **Settings → Security → Active Sessions**: własne urządzenia, przybliżona platforma i aplikacja, ostatnia aktywność i bieżąca sesja. Wylogowanie usuwa rzeczywistą sesję Supabase Auth. Wszystkie operacje Clouddera i prywatne pobieranie plików sprawdzają jej istnienie.
- **Admin → Users → Delete account**: wymaga administratora i wpisania DELETE. Nie można usunąć siebie ani innego administratora. Serwer blokuje konto i kończy sesje przed usuwaniem mediów i użytkownika Auth. Przy awarii czyszczenia administrator może ponowić operację na tym samym koncie.
- Osoba zbanowana widzi osobny ekran z powodem, końcem blokady, sprawdzeniem statusu i wylogowaniem, również w czasie konserwacji. Profil widoczny innym nie ujawnia powodu bana.
- Przy więcej niż trzech odznakach jeden przycisk **3+** pokazuje trzy miniatury, a po kliknięciu pełną listę z opisami.
- **Followers / Following**: lista otwierana na żądanie. Zwraca najwyżej 13 rekordów, wyświetla 12 i używa kursora UUID. Każdy rekord zawiera wyłącznie ID, nazwę i nazwę użytkownika; bez obrazów, odznak i postów. Prywatne listy wymagają dostępu do profilu.

## Zużycie zasobów

Sesja przechowuje tylko identyfikator, właściciela, krótką nazwę platformy/aplikacji i czas. Bez IP, lokalizacji, pełnego user-agent ani tokenów. Last seen może być zapisane najwyżej raz na trzy minuty, co sprawdza także baza. Ukryta aplikacja nie wysyła tych zapisów. Dane sesji znikają wraz z sesją Auth; podczas aktywności usuwane są również przeterminowane metadane.

Nowe tabele mają RLS i nie pozwalają klientowi pisać bezpośrednio. Kontrolowane funkcje ograniczają zakres danych. Windows używa zdarzeń Realtime do powiadomień, a kanały przeglądarkowy i Android używają push. Nie dodano pętli odpytywania o powiadomienia. Kolejka push powstaje tylko dla odbiorców posiadających subskrypcję i jest ograniczana do jednego dnia przy wysyłaniu kolejnych zdarzeń.

## Migracje i wdrożenie

Pliki migracji social_privacy_update, notification_policy, release_notifications i release_delivery rozszerzają istniejący schemat. Funkcja Edge **account** wymaga plików index.js, push.js i releases.js. JWT jest sprawdzany w treści funkcji, a każda operacja dodatkowo weryfikuje uprawnienia i sesję w bazie.

Windows i Android zapisują w Notifications informację o nowszym stabilnym wydaniu z OPszyszo/Cloudder/releases. Wersja zainstalowanej aplikacji jest porównywana liczbowo z tagiem wydania, a unikalny indeks uniemożliwia powielanie tego samego komunikatu na koncie. Wymagane są tagi v1.2.0 lub 1.2.0 (obsługiwany jest też skrót 1.2); szkice i prerelease są pomijane. Nie trzeba dodawać sekretu GitHub ani webhooka.

Ekrany Account suspended i Account deleted są częścią wspólnego interfejsu, więc działają także w Windows i Androidzie. Przy usuwaniu konta aktywny klient z wciąż ważnym JWT może odczytać wyłącznie stan usunięcia własnego konta. Pozostałe operacje są odrzucane. Po wygaśnięciu poświadczeń aplikacja wraca do logowania.

Konfiguracja push jest opisana w [powiadomieniach](notifications.md). Włączenie dostawców OAuth i ręcznego łączenia kont pozostaje opisane w [instrukcji kont](connected-accounts.md).

## Testy

Testy SQL obejmują przypinanie, prywatność, hashtagi, sugestie, paginację obserwujących, ukryte słowa, izolację i rzeczywiste kończenie sesji, ograniczenie zapisów czasu, ochronę usuwania kont oraz brak podwójnego pobrania zdarzenia push. Wszystkie konta są tymczasowymi rekordami w transakcji zakończonej ROLLBACK.

Testy przeglądarkowe w Brave sprawdzają zgodę push dopiero po kliknięciu, włączenie/wyłączenie subskrypcji, listę sesji, przypięty post, ujawnianie ukrytej treści, menu odznak i potwierdzenie usunięcia konta. Transport OAuth i zewnętrzne usługi są kontrolowane przez test. Dodatkowe testy funkcji account i Service Workera sprawdzają autoryzację usuwania, prywatność payloadów i nawigację.
