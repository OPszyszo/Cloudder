# Powiadomienia Clouddera

## Co działa bez dodatkowych kluczy

Powiadomienia w aplikacji używają istniejącej tabeli Supabase: lista, licznik nieprzeczytanych, przejście do treści i oznaczanie jako przeczytane.

W zainstalowanej wersji Windows przycisk **Settings → Notifications → Enable on this device** włącza natywne toasty Windows. Aplikacja korzysta z Windows.UI.Notifications i swojego skrótu z AppUserModelID, a nowe zdarzenia odbiera przez Supabase Realtime. **X** zawsze chowa okno do zasobnika i zleca powiadomienie o działaniu w tle, niezależnie od przełącznika powiadomień o aktywności. Kliknięcie ikony przywraca okno; **Exit** z jej menu kończy proces i odbieranie zdarzeń. Nie trzeba tworzyć projektu Firebase ani VAPID dla tego kanału. Windows może blokować wyświetlanie w ustawieniach systemowych albo trybie Nie przeszkadzać.

## Firebase — Android

Firebase to platforma Google. Cloudder potrzebuje wyłącznie **Firebase Cloud Messaging (FCM)** do dostarczania pushy Androida w tle. Konta, posty i dane pozostają w Supabase. FCM jest usługą bezpłatną, dostępną w planie Spark; inne produkty Firebase i limity używanego backendu mają oddzielne zasady rozliczeń. Nie trzeba włączać Analytics ani płatnego planu do samego FCM.

1. Otwórz [Firebase Console](https://console.firebase.google.com/) i utwórz projekt Cloudder. Analytics jest opcjonalne.
2. Dodaj aplikację **Android**, podając dokładny package name **app.cloudder.android**.
3. Pobierz **google-services.json** i zapisz go w android/app/. Plik zawiera konfigurację klienta; nie jest kluczem konta usługi. Repozytorium go ignoruje, aby nie publikować lokalnej konfiguracji przez pomyłkę.
4. W frontendowym **.env.local** ustaw **VITE_FIREBASE_CONFIGURED=true**. Nie zastępuj pozostałych wartości pliku.
5. W ustawieniach projektu Firebase skonfiguruj konto usługi mające prawo wysyłania komunikatów FCM HTTP v1. Prywatny plik JSON z jego kluczem zapisz jako sekret **FIREBASE_SERVICE_ACCOUNT** w **Supabase → Edge Functions → Secrets**. Nigdy nie umieszczaj go w Vite, APK, GitHubie ani czacie.
6. Zbuduj frontend, zsynchronizuj Capacitor i zbuduj APK. Włącz **Android Notifications** i **Enable on this device** po zalogowaniu. Zgoda Androida pojawi się dopiero po kliknięciu.

Obecny build, przygotowany bez projektu Firebase, nie udaje aktywnego FCM: przycisk opisuje brak konfiguracji. Test rzeczywistego dostarczenia wymaga nowego APK z plikiem Google i sekretu po stronie serwera.

## Web Push — Brave i inne przeglądarki

1. Lokalnie wygeneruj parę VAPID poleceniem: npx --yes web-push@4.0.0 generate-vapid-keys --json.
2. W Supabase Edge Functions Secrets zapisz **VAPID_PUBLIC_KEY**, **VAPID_PRIVATE_KEY** oraz **VAPID_SUBJECT**, np. mailto:support@example.com z rzeczywistym adresem kontaktowym.
3. Wdróż funkcję Edge `account`. Zalogowana aplikacja pobiera publiczny klucz z operacji `push_config`; nie trzeba kopiować go do Vercela ani budować aplikacji ponownie po konfiguracji VAPID. `VITE_VAPID_PUBLIC_KEY` pozostaje opcjonalnym ustawieniem zgodności. Klucz prywatny pozostaje wyłącznie sekretem serwera.
4. Po zalogowaniu kliknij **Enable on this device** i zaakceptuj zgodę przeglądarki. Samo wejście w ustawienia nie wywołuje pytania o zgodę.

Brave może wymagać włączenia obsługi usług push Google w swoich ustawieniach. Zmiany takich ustawień wykonuje użytkownik. Obsługa push zależy od możliwości danej przeglądarki i systemu.

W projekcie produkcyjnym Clouddera para VAPID i funkcja `account` zostały skonfigurowane 31 grudnia 2026 r. Konfiguracja serwera jest dostępna; rzeczywiste dostarczenie push wymaga zgody i subskrypcji konkretnej przeglądarki.

## Preferencje, prywatność i dostarczanie

**Enable Notifications** to przełącznik główny. Kanały **Browser**, **Windows**, **Android** i **In-App** oraz kategorie mają osobne ustawienia. Dodatkowy przycisk urządzenia zapisuje lub usuwa jego subskrypcję. Wyłączenie push nie wyłącza powiadomień wewnątrz aplikacji. Krytyczny ekran zawieszenia konta pozostaje dostępny niezależnie od ustawień.

Payloady systemowe zawierają tylko ogólny komunikat o nowej aktywności i identyfikator zdarzenia. Nie wysyłają tekstu prywatnych postów, komentarzy, nazw rozmówców ani treści ostrzeżeń. Dotknięcie otwiera /notifications, gdzie sesja i dostęp są ponownie sprawdzane.

Zdarzenia push są pobierane przez funkcję Edge po akcji, która je utworzyła. Transakcyjne przejęcie kolejki zapobiega ponownemu wysłaniu tego samego zdarzenia przez równoległe wywołania. Nieaktualne subskrypcje HTTP 404/410 oraz tokeny FCM UNREGISTERED są usuwane. Dostarczenie pozostaje zależne od sieci, dostawcy push i ustawień systemu.

## Nowe wydania GitHub

Windows i Android sprawdzają najnowszy stabilny Release repozytorium OPszyszo/Cloudder przy uruchomieniu i najwyżej raz na godzinę podczas działania. Android w tle czeka na powrót aplikacji na pierwszy plan; Windows może sprawdzić wydanie także przy działaniu w zasobniku. Nie jest to natychmiastowy webhook ani harmonogram działający po całkowitym zamknięciu aplikacji.

Backend ma jeden wspólny rekord pamięci podręcznej i odpytuje GitHub najwyżej raz na 15 minut dla całej aplikacji. W Notifications pojawia się komunikat tylko o wersji nowszej od zainstalowanej, z linkiem do strony Release. Wspólny identyfikator wydania zapobiega duplikatom na kilku urządzeniach. Obowiązują przełącznik główny i kategoria Account/system. Natywny komunikat systemowy wymaga również włączonego kanału i urządzenia; Android wymaga opisanej powyżej konfiguracji Firebase.

## Źródła

- [Firebase Cloud Messaging](https://firebase.google.com/docs/cloud-messaging)
- [Cennik Firebase](https://firebase.google.com/pricing)
- [FCM HTTP v1](https://firebase.google.com/docs/cloud-messaging/send/v1-api)
- [Capacitor Push Notifications](https://capacitorjs.com/docs/apis/push-notifications)
- [Windows toast notifications](https://learn.microsoft.com/en-us/windows/apps/develop/notifications/app-notifications/send-local-toast-other-apps)
