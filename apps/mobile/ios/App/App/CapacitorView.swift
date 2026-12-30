import SwiftUI
import Capacitor
import UIKit
import WebKit

final class SnowpackViewController: CAPBridgeViewController {
    private var keyboardScreenFrame: CGRect?
    private var checkedInitialContent = false

    override func viewDidLoad() {
        super.viewDidLoad()
        let center = NotificationCenter.default
        let names: [Notification.Name] = [
            UIResponder.keyboardWillChangeFrameNotification,
            UIResponder.keyboardDidChangeFrameNotification,
            UIResponder.keyboardDidShowNotification,
            UIResponder.keyboardWillHideNotification,
            UIResponder.keyboardDidHideNotification
        ]
        for name in names {
            center.addObserver(self, selector: #selector(keyboardChanged(_:)), name: name, object: nil)
        }
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    private func refreshWebContent() {
        guard let webView = webView else { return }
        webView.setNeedsLayout()
        webView.layoutIfNeeded()
        let scroll = webView.scrollView
        scroll.setNeedsLayout()
        scroll.layoutIfNeeded()
        scroll.layer.setNeedsDisplay()
        for layer in scroll.layer.sublayers ?? [] {
            layer.setNeedsDisplay()
        }
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !checkedInitialContent else { return }
        checkedInitialContent = true
        // A cold simulator can leave the first web view blank even after its page loads.
        for delay in [2.0, 6.0, 12.0] {
            DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
                self?.redrawInitialContent()
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 20.0) { [weak self] in
            self?.checkInitialContent()
        }
    }

    private func redrawInitialContent() {
        guard let webView = webView, view.window != nil else { return }
        refreshWebContent()
        let configuration = WKSnapshotConfiguration()
        configuration.afterScreenUpdates = true
        webView.takeSnapshot(with: configuration) { _, _ in }
    }

    private func checkInitialContent() {
        guard let webView = webView else { return }
        var finished = false
        let finish: (Bool) -> Void = { [weak self] ready in
            guard !finished else { return }
            finished = true
            guard let self = self else { return }
            if ready {
                self.redrawInitialContent()
            } else if let url = self.bridge?.config.appStartServerURL {
                NSLog("Snowpack: initial checklist did not load; reloading the web view once")
                self.webView?.load(URLRequest(url: url))
                DispatchQueue.main.asyncAfter(deadline: .now() + 4.0) { [weak self] in
                    self?.redrawInitialContent()
                }
            }
        }
        let script = """
        (() => {
          const list = document.querySelector('#checklist');
          return document.readyState !== 'loading' && !!list && list.childElementCount > 0;
        })()
        """
        webView.evaluateJavaScript(script) { result, error in
            finish(error == nil && (result as? Bool) == true)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 8.0) {
            finish(false)
        }
    }

    @objc private func keyboardChanged(_ notification: Notification) {
        if notification.name == UIResponder.keyboardWillHideNotification ||
           notification.name == UIResponder.keyboardDidHideNotification {
            keyboardScreenFrame = nil
        } else if let value = notification.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue {
            keyboardScreenFrame = value.cgRectValue
        }
        publishKeyboard()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in
            self?.publishKeyboard()
            if self?.keyboardScreenFrame == nil { self?.refreshWebContent() }
        }
    }

    private func publishKeyboard() {
        guard let webView = webView, let window = webView.window else { return }
        webView.layoutIfNeeded()
        var overlap: CGFloat = 0
        if let frame = keyboardScreenFrame {
            let converted = webView.convert(frame, from: window.screen.coordinateSpace)
            let intersection = webView.bounds.intersection(converted)
            if !intersection.isNull && intersection.height > 0 {
                overlap = max(0, webView.bounds.maxY - intersection.minY)
            }
            let guideTop = webView.keyboardLayoutGuide.layoutFrame.minY
            if guideTop > 0 && guideTop < webView.bounds.maxY {
                overlap = max(overlap, webView.bounds.maxY - guideTop)
            }
        }
        let fraction = webView.bounds.height > 0 ? Double(overlap / webView.bounds.height) : 0
        let js = "window.dispatchEvent(new CustomEvent('snowpack:keyboard',{detail:{height:\(Double(overlap)),fraction:\(fraction)}}))"
        webView.evaluateJavaScript(js, completionHandler: nil)
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        SnowpackViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
