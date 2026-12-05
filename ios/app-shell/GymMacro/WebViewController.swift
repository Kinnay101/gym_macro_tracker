import UIKit
import WebKit

/// Hülle um die Web-App (wie android/app-shell): zeigt sie in einer WKWebView und stellt ihr Apple Health über die
/// Brücke "GymHK" bereit – im selben Nachrichtenformat wie "GymHC" auf Android (siehe js/healthConnect.js):
///   Web → App:  { id, method, params }   (window.GymHK.postMessage(text))
///   App → Web:  { id, ok, result | error } (window.GymHK.onmessage({ data: text }))
/// Die Brücke gibt es nur für die eigene Adresse. Fremde Links öffnen in Safari.
final class WebViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler,
    UIDocumentPickerDelegate {

    static let appURL = URL(string: "https://kinnay101.github.io/gym_macro_tracker/")!
    static let appHost = "kinnay101.github.io"
    static let appPath = "/gym_macro_tracker"

    /// Version der Hülle (z. B. "1.0"); die Web-App zeigt daraus „1.0.<Web-Version>“.
    static var version: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
    }

    /// Legt window.GymHK an, bevor die Web-App startet. Nur im Hauptfenster und nur auf der eigenen Adresse.
    private static let bridgeJS = """
    (function () {
      if (window.GymHK || location.protocol !== 'https:' || location.host !== '\(appHost)') return;
      var h = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.gymhk;
      if (!h) return;
      var bridge = { onmessage: null, platform: 'ios', postMessage: function (t) { h.postMessage(String(t)); } };
      Object.defineProperty(window, 'GymHK', { value: bridge });
      Object.defineProperty(window, '__gymhkReceive', { value: function (t) {
        try { if (bridge.onmessage) bridge.onmessage({ data: t }); } catch (e) { console.warn('GymHK', e); }
      } });
    })();
    """

    private var web: WKWebView!
    private let health = HealthBridge()
    private var pendingSave: (id: Int, url: URL)?

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func loadView() {
        let config = WKWebViewConfiguration()
        config.limitsNavigationsToAppBoundDomains = true  // nötig für Service Worker (offline) in WKWebView
        config.allowsInlineMediaPlayback = true           // Kamerabild des Scanners in der Seite statt Vollbild
        config.mediaTypesRequiringUserActionForPlayback = []
        // „Mobile/15E148“ wie Safari, dazu die Kennung für die Versionsanzeige (wie Android „GymMacroApp/1.6“)
        config.applicationNameForUserAgent = "Mobile/15E148 GymMacroApp/\(Self.version)"

        let content = WKUserContentController()
        content.addUserScript(WKUserScript(source: Self.bridgeJS, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        content.add(WeakMessageHandler(self), name: "gymhk")
        config.userContentController = content

        let background = UIColor(named: "LaunchBackground") ?? .black
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isOpaque = false
        web.backgroundColor = background
        web.scrollView.backgroundColor = background
        // Ränder (Notch, Home-Balken) rechnet die Web-App selbst ein (viewport-fit=cover, env(safe-area-inset-*))
        web.scrollView.contentInsetAdjustmentBehavior = .never
        #if DEBUG
        if #available(iOS 16.4, *) { web.isInspectable = true }
        #endif
        view = web
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        web.load(URLRequest(url: Self.appURL))
    }

    private func isOwnPage(_ url: URL) -> Bool {
        url.scheme == "https" && url.host == Self.appHost && url.path.hasPrefix(Self.appPath)
    }

    // MARK: - Navigation

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        if isOwnPage(url) || ["about", "blob", "data"].contains(url.scheme ?? "") {
            decisionHandler(.allow)
            return
        }
        // Alles andere (Quellenhinweise, Mail-Links, Supabase …) in Safari bzw. der passenden App öffnen
        if action.targetFrame?.isMainFrame ?? true { UIApplication.shared.open(url) }
        decisionHandler(.cancel)
    }

    /// target="_blank" / window.open → extern öffnen statt ein zweites Fenster zu erzeugen
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url {
            if isOwnPage(url) { webView.load(URLRequest(url: url)) } else { UIApplication.shared.open(url) }
        }
        return nil
    }

    /// Web-Inhalt abgestürzt (z. B. wenig Speicher im Hintergrund) → neu laden statt weisser Seite
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    // MARK: - Kamera (Barcode-Scanner), Dialoge

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        let own = origin.protocol == "https" && origin.host == Self.appHost && frame.isMainFrame
        decisionHandler(own && type == .camera ? .grant : .deny)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: NSLocalizedString("Abbrechen", comment: ""), style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }

    // MARK: - Brücke GymHK

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        let origin = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, origin.protocol == "https", origin.host == Self.appHost,
              let text = message.body as? String, let data = text.data(using: .utf8),
              let msg = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return }
        let id = (msg["id"] as? NSNumber)?.intValue ?? 0
        let params = msg["params"] as? [String: Any] ?? [:]
        switch msg["method"] as? String {
        case "status": run(id) { await self.health.status() }
        case "requestPermissions": run(id) { try await self.health.requestPermissions() }
        case "read": run(id) { try await self.health.read(params) }
        case "writeNutrition": run(id) { try await self.health.writeNutrition(params) }
        case "openSettings": openHealthApp(id)
        case "saveFile": saveFile(id, params)
        default: send(["id": id, "ok": false, "error": "unknown method"])
        }
    }

    private func run(_ id: Int, _ block: @escaping () async throws -> [String: Any]) {
        Task { @MainActor in
            do {
                send(["id": id, "ok": true, "result": try await block()])
            } catch {
                send(["id": id, "ok": false, "error": String(describing: error)])
            }
        }
    }

    private func send(_ message: [String: Any]) {
        // Ungültige Werte (NaN, ∞) würden JSONSerialization abstürzen lassen → vorher prüfen
        guard JSONSerialization.isValidJSONObject(message),
              let data = try? JSONSerialization.data(withJSONObject: message),
              let text = String(data: data, encoding: .utf8) else {
            if let id = message["id"] { send(["id": id, "ok": false, "error": "invalid result"]) }
            return
        }
        web.callAsyncJavaScript("window.__gymhkReceive && window.__gymhkReceive(t)", arguments: ["t": text],
                                in: nil, in: .page, completionHandler: nil)
    }

    /// iOS hat keine Seite „Health-Rechte dieser App“, die man direkt öffnen kann → Health-App öffnen
    /// (dort: Teilen → Apps → Gym Macro), sonst die Einstellungen der App.
    private func openHealthApp(_ id: Int) {
        let health = URL(string: "x-apple-health://")!
        let settings = URL(string: UIApplication.openSettingsURLString)!
        UIApplication.shared.open(health) { ok in
            if !ok { UIApplication.shared.open(settings) }
            self.send(["id": id, "ok": true, "result": ["opened": ok ? "health" : "settings"]])
        }
    }

    // MARK: - Datei speichern (Daten exportieren)

    /// Wie Android saveFile: Dialog „In Dateien sichern“. Ergebnis { saved: true/false }.
    private func saveFile(_ id: Int, _ params: [String: Any]) {
        let raw = (params["name"] as? String) ?? ""
        var name = raw.replacingOccurrences(of: "[^A-Za-z0-9._-]", with: "_", options: .regularExpression)
        if name.isEmpty { name = "gym-macro-tracker.json" }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        do {
            try ((params["text"] as? String) ?? "").write(to: url, atomically: true, encoding: .utf8)
        } catch {
            send(["id": id, "ok": false, "error": "write failed"])
            return
        }
        if let old = pendingSave { send(["id": old.id, "ok": true, "result": ["saved": false]]) }
        pendingSave = (id, url)
        let picker = UIDocumentPickerViewController(forExporting: [url], asCopy: true)
        picker.delegate = self
        present(picker, animated: true)
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        finishSave(saved: true)
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        finishSave(saved: false)
    }

    private func finishSave(saved: Bool) {
        guard let p = pendingSave else { return }
        pendingSave = nil
        try? FileManager.default.removeItem(at: p.url)
        send(["id": p.id, "ok": true, "result": ["saved": saved]])
    }
}

/// WKUserContentController hält seine Empfänger fest → schwacher Verweis, damit nichts im Speicher hängen bleibt.
private final class WeakMessageHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(controller, didReceive: message)
    }
}
