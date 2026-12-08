import SwiftUI
import WebKit

/// Adresse du site : l'appli l'affiche, donc chaque publication arrive toute seule dans l'appli.
let siteURL = URL(string: "https://theotrocellier-hub.github.io/voyant/")!
let siteHost = "theotrocellier-hub.github.io"

struct WebView: UIViewRepresentable {
    let bridge: BLEBridge

    func makeCoordinator() -> Coordinator { Coordinator(bridge: bridge) }

    func makeUIView(context: Context) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        // domaine « de l'appli » : permet le mode hors ligne (service worker) et l'injection du Bluetooth
        cfg.limitsNavigationsToAppBoundDomains = true
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.applicationNameForUserAgent = "Mobile/15E148 Safari/604.1 VoyantIOS"
        let ucc = cfg.userContentController
        if let url = Bundle.main.url(forResource: "bluetooth-polyfill", withExtension: "js"),
           let src = try? String(contentsOf: url, encoding: .utf8) {
            ucc.addUserScript(WKUserScript(source: src, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        ucc.add(WeakHandler(context.coordinator), name: "ble")

        let wv = WKWebView(frame: .zero, configuration: cfg)
        wv.navigationDelegate = context.coordinator
        wv.uiDelegate = context.coordinator
        wv.isOpaque = false
        wv.backgroundColor = UIColor(red: 0.059, green: 0.071, blue: 0.082, alpha: 1)
        wv.scrollView.backgroundColor = wv.backgroundColor
        wv.scrollView.contentInsetAdjustmentBehavior = .never
        wv.allowsBackForwardNavigationGestures = false
        if #available(iOS 16.4, *) { wv.isInspectable = true }   // débogage avec Safari sur le Mac
        context.coordinator.web = wv
        bridge.send = { [weak wv] s in wv?.evaluateJavaScript(s, completionHandler: nil) }
        wv.load(URLRequest(url: siteURL))
        return wv
    }

    func updateUIView(_ wv: WKWebView, context: Context) {}

    /// évite que la page et le coordinateur se retiennent l'un l'autre
    final class WeakHandler: NSObject, WKScriptMessageHandler {
        weak var target: WKScriptMessageHandler?
        init(_ t: WKScriptMessageHandler) { target = t }
        func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage) {
            target?.userContentController(u, didReceive: m)
        }
    }

    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
        let bridge: BLEBridge
        weak var web: WKWebView?
        private var downloads: [ObjectIdentifier: URL] = [:]

        init(bridge: BLEBridge) { self.bridge = bridge }

        func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage) {
            if let body = m.body as? [String: Any] { bridge.handle(body) }
        }

        private var top: UIViewController? {
            var vc = web?.window?.rootViewController
            while let p = vc?.presentedViewController { vc = p }
            return vc
        }

        // MARK: navigation : le site dans l'appli, le reste dans Safari
        func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            if a.shouldPerformDownload { return decisionHandler(.download) }
            guard let url = a.request.url else { return decisionHandler(.allow) }
            let s = url.scheme ?? ""
            if s == "blob" || s == "data" || s == "about" { return decisionHandler(.allow) }
            if url.host == siteHost && a.targetFrame != nil { return decisionHandler(.allow) }
            if s == "http" || s == "https" || s == "mailto" || s == "tel" {
                UIApplication.shared.open(url)
                return decisionHandler(.cancel)
            }
            decisionHandler(.allow)
        }

        func webView(_ w: WKWebView, decidePolicyFor r: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
            decisionHandler(r.canShowMIMEType ? .allow : .download)
        }

        // liens « nouvel onglet »
        func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = a.request.url {
                if url.host == siteHost { w.load(URLRequest(url: url)) } else { UIApplication.shared.open(url) }
            }
            return nil
        }

        // pas de réseau et pas encore de copie gardée : petite page d'attente
        func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) {
            let code = (e as NSError).code
            if code == NSURLErrorCancelled || code == 102 { return }
            w.loadHTMLString("""
            <html><head><meta name="viewport" content="width=device-width,initial-scale=1">
            <style>body{background:#050608;color:#fff;font:17px -apple-system;display:flex;flex-direction:column;align-items:center;justify-content:center;height:90vh;text-align:center;padding:0 24px}
            button{margin-top:18px;font:600 17px -apple-system;padding:12px 22px;border-radius:12px;border:0;background:#ff1e2d;color:#fff}</style></head>
            <body><p><b>Pas de réseau</b></p><p>La première ouverture a besoin d'internet. Ensuite, l'appli marche aussi sans réseau.</p>
            <button onclick="location.href='\(siteURL.absoluteString)'">Réessayer</button></body></html>
            """, baseURL: nil)
        }

        // MARK: fenêtres alert / confirm / prompt de la page
        func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage msg: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping () -> Void) {
            let a = UIAlertController(title: nil, message: msg, preferredStyle: .alert)
            a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
            guard let t = top else { return completionHandler() }
            t.present(a, animated: true)
        }

        func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage msg: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
            let a = UIAlertController(title: nil, message: msg, preferredStyle: .alert)
            a.addAction(UIAlertAction(title: "Annuler", style: .cancel) { _ in completionHandler(false) })
            a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
            guard let t = top else { return completionHandler(false) }
            t.present(a, animated: true)
        }

        func webView(_ w: WKWebView, runJavaScriptTextInputPanelWithPrompt p: String, defaultText: String?, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
            let a = UIAlertController(title: nil, message: p, preferredStyle: .alert)
            a.addTextField { $0.text = defaultText }
            a.addAction(UIAlertAction(title: "Annuler", style: .cancel) { _ in completionHandler(nil) })
            a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(a.textFields?.first?.text) })
            guard let t = top else { return completionHandler(nil) }
            t.present(a, animated: true)
        }

        // accéléromètre (G-mètre) : autorisé sans redemander
        @available(iOS 15.0, *)
        func webView(_ w: WKWebView, requestDeviceOrientationAndMotionPermissionFor origin: WKSecurityOrigin, initiatedByFrame f: WKFrameInfo, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
            decisionHandler(origin.host == siteHost ? .grant : .prompt)
        }

        // MARK: fichiers exportés (journal, rapport, image du banc) : feuille de partage iOS
        func webView(_ w: WKWebView, navigationAction a: WKNavigationAction, didBecome d: WKDownload) { d.delegate = self }
        func webView(_ w: WKWebView, navigationResponse r: WKNavigationResponse, didBecome d: WKDownload) { d.delegate = self }

        func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename name: String, completionHandler: @escaping (URL?) -> Void) {
            let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            let url = dir.appendingPathComponent(name.isEmpty ? "fichier" : name)
            downloads[ObjectIdentifier(d)] = url
            completionHandler(url)
        }

        func downloadDidFinish(_ d: WKDownload) {
            guard let url = downloads.removeValue(forKey: ObjectIdentifier(d)), let t = top, let w = web else { return }
            let vc = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            vc.popoverPresentationController?.sourceView = w
            vc.popoverPresentationController?.sourceRect = CGRect(x: w.bounds.midX, y: w.bounds.midY, width: 1, height: 1)
            t.present(vc, animated: true)
        }

        func download(_ d: WKDownload, didFailWithError e: Error, resumeData: Data?) {
            downloads.removeValue(forKey: ObjectIdentifier(d))
        }
    }
}
