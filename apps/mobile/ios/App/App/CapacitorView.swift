import SwiftUI
import Capacitor
import UIKit

final class SnowpackViewController: CAPBridgeViewController {
    private var keyboardScreenFrame: CGRect?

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
