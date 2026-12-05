# iPhone-Hülle (Gym Macro)

Kleine iPhone-App, die die Web-App (https://kinnay101.github.io/gym_macro_tracker/) in einer WKWebView zeigt und ihr
**Apple Health** direkt bereitstellt – Gegenstück zur Android-Hülle in `android/app-shell`. Verteilt wird sie privat über
**TestFlight**, nicht im öffentlichen App Store.

## Aufbau

| Datei | Zweck |
|---|---|
| `project.yml` | XcodeGen-Beschreibung; daraus entsteht `GymMacro.xcodeproj` (nicht im Repo) |
| `GymMacro/AppDelegate.swift` | Start: ein Fenster mit `WebViewController` |
| `GymMacro/WebViewController.swift` | WKWebView, Navigation (fremde Links → Safari), Kamera, Brücke `GymHK`, Datei sichern |
| `GymMacro/HealthBridge.swift` | HealthKit: Rechte, Lesen (Tage, Gewicht, Körperfett, Workouts, Schlaf), Mahlzeiten schreiben |
| `GymMacro/Info.plist` | App-Name, Texte für Kamera/Health, `WKAppBoundDomains` (nötig für Service Worker und Brücke) |
| `GymMacro/PrivacyInfo.xcprivacy` | Datenschutz-Angaben für Apple |
| `GymMacro/Assets.xcassets` | App-Icon (aus `tools/make_icons.py`), Startfarbe |

**Brücke `GymHK`:** gleiche Nachrichten und Antworten wie `GymHC` auf Android (siehe Kopf von `js/healthConnect.js`).
Die Web-App erkennt die Hülle an `window.GymHK` und zeigt dann im Profil die Karte „Apple Health“ statt der
Kurzbefehl-Anleitung. Die Versionsanzeige liest `GymMacroApp/<Version>` aus dem User-Agent (z. B. „1.0.113“).

**Unterschied zu Android:** iOS verrät nicht, welche Lese-Rechte erlaubt wurden. Nach der Abfrage gelten alle als
„erlaubt“; nicht erlaubte Arten liefern einfach keine Daten. Rechte ändert man in der Health-App
(Profilbild → Apps → Gym Macro).

## Bauen

Es gibt keinen Mac – gebaut wird in der Cloud mit GitHub Actions (macOS, für öffentliche Repos gratis):

- `.github/workflows/ios-build.yml` übersetzt die App für den Simulator (ohne Signatur) bei jeder Änderung unter `ios/`.
  Zeigt nur, ob der Code baut.
- Der Upload nach TestFlight (signiert) kommt als eigener Workflow dazu, sobald das Apple-Konto steht.

Lokal auf einem Mac: `brew install xcodegen`, dann in diesem Ordner `xcodegen generate` und `GymMacro.xcodeproj` öffnen.

## Was nur du machen kannst (für TestFlight)

1. **Apple Developer Program** beitreten (99 USD/Jahr) mit deiner privaten Apple-ID.
2. In **App Store Connect** eine App anlegen: Bundle-ID `io.github.kinnay101.gymmacro`, Name z. B. „Gym Macro“,
   Fähigkeit **HealthKit** einschalten.
3. Einen **App Store Connect API-Schlüssel** erstellen (Rolle „App Manager“) und die drei Werte als
   **GitHub Secrets** im Repo eintragen: Schlüssel-Datei (`.p8`), Key-ID, Issuer-ID.
   Nie in Dateien, Chat oder OneDrive.
4. In TestFlight dich und Freunde als Tester einladen (interne Tester: bis 100 Personen mit Zugang zum Team,
   externe Tester: per Link nach kurzer Prüfung durch Apple).

## Hinweise

- Daten der iPhone-App und der Home-Bildschirm-Web-App sind getrennt gespeichert → in der App mit dem Konto anmelden,
  dann kommt alles über den Sync.
- Wer die App nutzt, schaltet die Kurzbefehl-Automation „Gym Sync“ aus – sonst landen Mahlzeiten doppelt in Health.
- TestFlight-Builds laufen nach 90 Tagen ab → spätestens dann einen neuen Build hochladen.
