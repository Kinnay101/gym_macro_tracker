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
- `.github/workflows/ios-testflight.yml` signiert die App und lädt sie nach TestFlight hoch – nur von Hand gestartet
  (GitHub → Actions → „iPhone-App nach TestFlight“ → Run workflow). Signiert wird mit einem eigenen „Apple Distribution“-
  Zertifikat aus den Secrets (nur für den Lauf in einem eigenen Schlüsselbund); das Profil holt Xcode über den
  API-Schlüssel. Apples „Cloud Signing“ allein ging nicht: App Store Connect meldete „Invalid Signature“ (9.12.).
  Kein Zertifikat, kein Profil im Repo. Build-Nummer = Nummer des Workflow-Laufs.

Lokal auf einem Mac: `brew install xcodegen`, dann in diesem Ordner `xcodegen generate` und `GymMacro.xcodeproj` öffnen.

## Was nur du machen kannst (für TestFlight)

1. **Apple Developer Program** beitreten (99 USD/Jahr) mit deiner privaten Apple-ID und warten, bis es freigeschaltet ist.
2. **Bundle-ID registrieren:** developer.apple.com → Account → Certificates, IDs & Profiles → Identifiers → „+“ →
   App IDs → App → Beschreibung „Gym Macro“, Bundle ID *Explicit* `io.github.kinnay101.gymmacro`,
   bei Capabilities **HealthKit** ankreuzen → Register.
3. **App anlegen:** appstoreconnect.apple.com → Apps → „+“ → Neue App → iOS, Name z. B. „Gym Macro“
   (muss im ganzen App Store einmalig sein, sonst z. B. „Gym Macro Tracker“), Sprache Deutsch,
   Bundle-ID von Schritt 2, SKU z. B. `gymmacro`, Zugriff „Vollständig“.
4. **API-Schlüssel:** App Store Connect → Benutzer und Zugriff → Integrationen → App Store Connect API →
   Team-Schlüssel „+“ → Name „GitHub“, Zugriff **Admin** (nur damit darf Cloud Signing Zertifikate erstellen).
   Die `.p8`-Datei lässt sich nur **einmal** herunterladen.
5. **GitHub Secrets eintragen:** github.com/Kinnay101/gym_macro_tracker → Settings → Secrets and variables → Actions →
   New repository secret, viermal:
   - `APPLE_TEAM_ID` – Team-ID (developer.apple.com → Account → Mitgliedschaft, 10 Zeichen)
   - `ASC_KEY_ID` – Schlüssel-ID aus Schritt 4
   - `ASC_ISSUER_ID` – Issuer-ID (steht oben auf der Seite mit den Schlüsseln)
   - `ASC_KEY_P8` – den ganzen Text der `.p8`-Datei (mit Editor öffnen, alles kopieren inkl. BEGIN/END-Zeilen)

   Danach die `.p8`-Datei löschen (auch aus „Downloads“ und dem Papierkorb) – nie in OneDrive, Chat oder Mail.
   Geht der Schlüssel verloren oder an Fremde: in App Store Connect widerrufen und neu erstellen.
6. **Verteilungs-Zertifikat:** privater Schlüssel und Anfrage liegen in `%USERPROFILE%\.gym-macro-signing\ios\`
   (nie in OneDrive). developer.apple.com → Certificates → „+“ → **Apple Distribution** → die Datei
   `GymMacroDistribution.certSigningRequest` hochladen → `distribution.cer` in denselben Ordner speichern. Daraus
   entstehen `dist.p12`, `DIST_P12_BASE64.txt` und `DIST_P12_PASSWORD.txt` → zwei Secrets `DIST_P12_BASE64` und
   `DIST_P12_PASSWORD` (Inhalt der Textdateien). Läuft nach einem Jahr ab oder geht verloren: widerrufen, neu erstellen.
7. **Hochladen:** GitHub → Actions → „iPhone-App nach TestFlight“ → Run workflow. Nach 5–30 Min. erscheint der Build in
   App Store Connect → TestFlight.
8. **Tester:** TestFlight → Interne Tests → Gruppe anlegen, dich hinzufügen → auf dem iPhone die App **TestFlight**
   installieren und die Einladung annehmen. Freunde ohne Zugang zum Team: Externe Tests (öffentlicher Link,
   erster Build braucht eine kurze Prüfung durch Apple).

## Hinweise

- Daten der iPhone-App und der Home-Bildschirm-Web-App sind getrennt gespeichert → in der App mit dem Konto anmelden,
  dann kommt alles über den Sync.
- Wer die App nutzt, schaltet die Kurzbefehl-Automation „Gym Sync“ aus – sonst landen Mahlzeiten doppelt in Health.
- TestFlight-Builds laufen nach 90 Tagen ab → spätestens dann einen neuen Build hochladen.
