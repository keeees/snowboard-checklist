import XCTest
import UIKit

// Drives the main checklist path in the Snowpack iOS app through accessibility.
// Screenshots are kept as XCTAttachments and exported from the .xcresult bundle by CI.
final class ChecklistPathUITests: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: "com.snowpack.checklist")
    let addedItem = "CI 测试雪蜡"

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    // Downsampled pixels from the area between the status bar and the bottom dock.
    // Ignore the right edge, where transient scroll indicators appear.
    func contentPixels(_ image: UIImage) -> [UInt8] {
        guard let cg = image.cgImage else { return [] }
        let w = 100, h = 200
        var pixels = [UInt8](repeating: 0, count: w * h * 4)
        pixels.withUnsafeMutableBytes { buffer in
            let context = CGContext(data: buffer.baseAddress, width: w, height: h, bitsPerComponent: 8,
                                    bytesPerRow: w * 4, space: CGColorSpaceCreateDeviceRGB(),
                                    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue)
            context?.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
        }
        var content: [UInt8] = []
        for y in 16..<174 {
            for x in 3..<95 {
                let i = (y * w + x) * 4
                content.append(pixels[i])
                content.append(pixels[i + 1])
                content.append(pixels[i + 2])
            }
        }
        return content
    }

    var snapSequence = 0

    // XCUIScreen.main.screenshot() can fail the test with
    // "Timed out while requesting screenshot" even after the checklist is visible.
    // Ask the host script to capture the simulator with simctl instead.
    // The blank-screen and settle checks below still run on the captured image.
    func captureScreen(_ name: String) -> UIImage {
        snapSequence += 1
        let seq = snapSequence
        var dirs: [URL] = []
        if let shared = ProcessInfo.processInfo.environment["IOS_SNAP_DIR"], !shared.isEmpty {
            dirs.append(URL(fileURLWithPath: shared, isDirectory: true))
        }
        dirs.append(URL(fileURLWithPath: NSTemporaryDirectory(), isDirectory: true))
        let request = "\(seq)\n\(name)\n"
        var wrote = false
        for dir in dirs {
            let requestURL = dir.appendingPathComponent("ios-snap-request.txt")
            do {
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                try request.write(to: requestURL, atomically: true, encoding: .utf8)
                wrote = true
                break
            } catch {
                continue
            }
        }
        if !wrote {
            XCTFail("Could not request simulator screenshot for \(name)")
            return UIImage()
        }
        let deadline = Date().addingTimeInterval(90)
        while Date() < deadline {
            for dir in dirs {
                let response = dir.appendingPathComponent("ios-snap-response-\(seq).png")
                if let image = UIImage(contentsOfFile: response.path), image.cgImage != nil {
                    try? FileManager.default.removeItem(at: response)
                    try? FileManager.default.removeItem(at: dir.appendingPathComponent("ios-snap-request.txt"))
                    return image
                }
            }
            Thread.sleep(forTimeInterval: 0.2)
        }
        XCTFail("Simulator screenshot for \(name) was not captured")
        return UIImage()
    }

    func snap(_ name: String) {
        var screenshot = captureScreen(name)
        var previous = contentPixels(screenshot)
        var stable = 0
        var rendered = false
        // The confirmation toast disappears after a few seconds; capture its current state
        // only after the underlying form has closed.
        let failure = name.hasPrefix("99-") || name.hasPrefix("defect-")
        // The 12s settle window is observation time on the screen. Host simctl
        // capture can take several seconds, and charging that wait against the
        // window can leave fewer than the two stable comparisons the check needs.
        // Capture latency is excluded from the deadline. stable >= 2 and the
        // blank-screen check are unchanged, and two comparisons are still required.
        var deadline = Date().addingTimeInterval(12)
        var comparisons = 0
        var reactivatedForBlank = false
        while !failure && stable < 2 && (Date() < deadline || comparisons < 2) {
            Thread.sleep(forTimeInterval: 0.6)
            let captureStarted = Date()
            screenshot = captureScreen(name)
            deadline = deadline.addingTimeInterval(Date().timeIntervalSince(captureStarted))
            comparisons += 1
            let current = contentPixels(screenshot)
            var colors: [Int: Int] = [:]
            var changed = 0
            var count = 0
            for i in stride(from: 0, to: current.count, by: 3) {
                let key = (Int(current[i]) / 16) * 256 + (Int(current[i + 1]) / 16) * 16 + Int(current[i + 2]) / 16
                colors[key, default: 0] += 1
                count += 1
                if previous.count == current.count {
                    let diff = abs(Int(current[i]) - Int(previous[i])) +
                               abs(Int(current[i + 1]) - Int(previous[i + 1])) +
                               abs(Int(current[i + 2]) - Int(previous[i + 2]))
                    if diff > 30 { changed += 1 }
                }
            }
            let dominant = colors.values.max() ?? 0
            rendered = count > 0 && Double(count - dominant) / Double(count) >= 0.005
            // The submission screenshot may lose its transient toast between frames.
            // Compare generously there, while still requiring rendered content.
            let allowed = name == "05b-add-item-submitted" ? count / 12 : max(8, count / 500)
            if rendered && previous.count == current.count && changed <= allowed {
                stable += 1
            } else {
                stable = 0
            }
            previous = current
            if stable >= 2 { break }
            // A rendered checklist can stay visually blank if the web view stops painting.
            // Reactivate once so WebKit redraws, then keep the same blank and settle checks.
            if !rendered && !reactivatedForBlank && comparisons >= 2 {
                reactivatedForBlank = true
                app.activate()
                Thread.sleep(forTimeInterval: 1.0)
                deadline = Date().addingTimeInterval(12)
            }
        }
        let attachment = XCTAttachment(image: screenshot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        if !failure {
            XCTAssertTrue(rendered, "Screenshot NAME is blank".replacingOccurrences(of: "NAME", with: name))
            XCTAssertGreaterThanOrEqual(stable, 2, "Screenshot NAME did not settle".replacingOccurrences(of: "NAME", with: name))
        }
    }

    func dumpHierarchy(_ label: String) {
        let attachment = XCTAttachment(string: app.debugDescription)
        attachment.name = label
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    func checkboxes() -> XCUIElementQuery {
        app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "勾选 "))
    }

    func element(labeled label: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).firstMatch
    }

    func waitForChecklist(timeout: TimeInterval = 40) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if checkboxes().count > 0 { return true }
            sleep(1)
        }
        return false
    }

    // Web accessibility can report an element as hittable even when a fixed overlay
    // covers it. Require the whole element to sit between the status bar and the dock.
    func isInVisibleContent(_ element: XCUIElement) -> Bool {
        guard element.exists else { return false }
        let frame = element.frame
        let height = app.frame.height
        let top: CGFloat = height >= 852 ? 62 : 20
        let dock = app.buttons["清单"]
        let bottom = dock.exists ? dock.frame.minY - 8 : height - 116
        guard frame.height > 0, frame.minY >= top, frame.maxY <= bottom else { return false }
        return element.isHittable
    }

    func scrollTo(_ element: XCUIElement) {
        var tries = 0
        while tries < 12 && !isInVisibleContent(element) {
            let height = app.frame.height
            var distance = height * 0.32
            if element.exists {
                // Bring the target close to the middle, without a momentum fling.
                distance = element.frame.midY - height * 0.5
                distance = max(-height * 0.4, min(height * 0.4, distance))
                if abs(distance) < 40 { distance = distance < 0 ? -40 : 40 }
            }
            let origin = app.coordinate(withNormalizedOffset: .zero)
            let start = origin.withOffset(CGVector(dx: app.frame.midX, dy: height * 0.5 + distance / 2))
            let end = origin.withOffset(CGVector(dx: app.frame.midX, dy: height * 0.5 - distance / 2))
            start.press(forDuration: 0.05, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.2)
            Thread.sleep(forTimeInterval: 0.4)
            tries += 1
        }
    }

    func testMainChecklistPath() throws {
        app.launch()
        if !waitForChecklist() {
            snap("99-failure-launch")
            dumpHierarchy("hierarchy-launch")
            XCTFail("Checklist did not render after launch")
            return
        }
        sleep(1)
        snap("01-launch")
        dumpHierarchy("hierarchy-launch")

        let skip = app.buttons["跳过"]
        if skip.exists && skip.isHittable {
            skip.tap()
            sleep(1)
        }
        snap("02-checklist")

        var target: XCUIElement?
        for index in 0..<checkboxes().count {
            let box = checkboxes().element(boundBy: index)
            if box.exists && (box.value as? String) != "1" {
                target = box
                break
            }
        }
        guard let target = target else {
            dumpHierarchy("hierarchy-no-target")
            XCTFail("No unchecked checklist item found")
            return
        }
        let targetLabel = target.label
        let checkbox = element(labeled: targetLabel)
        scrollTo(checkbox)
        sleep(1)
        let beforeTap = checkbox.frame
        let visibleBeforeTap = isInVisibleContent(checkbox)
        if !visibleBeforeTap {
            snap("99-failure-checkbox-not-visible")
            dumpHierarchy("hierarchy-checkbox-not-visible")
        }
        XCTAssertTrue(visibleBeforeTap, "Item \(targetLabel) is not fully visible above the dock: \(beforeTap)")
        checkbox.tap()
        let checkedTarget = element(labeled: targetLabel)
        let becameChecked = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", "1"), object: checkedTarget)
        _ = XCTWaiter.wait(for: [becameChecked], timeout: 8)
        let checkedValue = checkedTarget.value as? String
        if checkedValue != "1" {
            snap("99-failure-checkbox-not-checked")
            dumpHierarchy("hierarchy-checkbox-not-checked")
        }
        XCTAssertEqual(checkedValue, "1", "Item \(targetLabel) did not become checked; frame before tap: \(beforeTap)")
        snap("03-item-checked")

        let addButton = app.buttons["添加装备"]
        scrollTo(addButton)
        XCTAssertTrue(addButton.exists, "Add item button missing")
        addButton.tap()
        let nameField = app.textFields["名称"]
        let nameById = app.textFields.firstMatch
        let field = nameField.waitForExistence(timeout: 8) ? nameField : nameById
        XCTAssertTrue(field.waitForExistence(timeout: 8), "Add item form did not open")
        snap("04-add-item-form")
        field.tap()
        // typeText can drop characters when the simulator keyboard language does not
        // match the string, and Chinese input is intermittent. Paste the exact name,
        // then still require that the field value is exactly that name.
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 8), "Keyboard did not appear before entering the item name")
        UIPasteboard.general.string = addedItem
        app.typeKey("v", modifierFlags: .command)
        let filled = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", addedItem), object: field)
        var entered = XCTWaiter.wait(for: [filled], timeout: 8) == .completed
        // Command-V can open the edit menu instead of pasting. If Paste is showing
        // and the field is still empty, tap Paste, then still require the exact name.
        if !entered {
            let pasteItem = app.menuItems["Paste"].firstMatch
            if pasteItem.waitForExistence(timeout: 2) {
                pasteItem.tap()
                let filledAfterPaste = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", addedItem), object: field)
                entered = XCTWaiter.wait(for: [filledAfterPaste], timeout: 8) == .completed
            }
        }
        // Command-V can also be dropped with no Paste menu and an empty field.
        // Retry the paste once, then still require the exact name.
        if !entered {
            field.tap()
            UIPasteboard.general.string = addedItem
            app.typeKey("v", modifierFlags: .command)
            let filledAfterRetry = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", addedItem), object: field)
            entered = XCTWaiter.wait(for: [filledAfterRetry], timeout: 8) == .completed
            if !entered {
                let pasteItem = app.menuItems["Paste"].firstMatch
                if pasteItem.waitForExistence(timeout: 2) {
                    pasteItem.tap()
                    let filledAfterRetryPaste = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value == %@", addedItem), object: field)
                    entered = XCTWaiter.wait(for: [filledAfterRetryPaste], timeout: 8) == .completed
                }
            }
        }
        if !entered {
            snap("99-failure-item-name")
            dumpHierarchy("hierarchy-item-name")
            let observed = field.exists ? String(describing: field.value) : "<missing>"
            XCTFail("Item name was not entered; observed value: \(observed)")
        }
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 8), "Keyboard did not appear")
        snap("05-add-item-filled")
        // Defect check: with the keyboard still up, 保存 must be visible and hittable, and the test taps it.
        let save = app.buttons["保存"].firstMatch
        XCTAssertTrue(save.waitForExistence(timeout: 5), "保存 button missing")
        let keyboardUp = app.keyboards.count > 0
        XCTAssertTrue(keyboardUp, "Keyboard was not up while editing the item name")
        let saveHittable = save.isHittable
        if !saveHittable { snap("defect-save-not-hittable") }
        XCTAssertTrue(saveHittable, "保存 is not hittable while the keyboard is up")
        let keyboard = app.keyboards.firstMatch
        XCTAssertLessThanOrEqual(save.frame.maxY, keyboard.frame.minY + 1, "保存 overlaps the keyboard")
        let position = "save=\(save.frame) keyboard=\(keyboard.frame)"
        let geometry = XCTAttachment(string: position)
        geometry.name = "keyboard-geometry.txt"
        geometry.lifetime = .keepAlways
        add(geometry)
        save.tap()
        let added = element(labeled: "勾选 " + addedItem)
        XCTAssertTrue(added.waitForExistence(timeout: 10), "Added item did not appear")
        let formClosed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: field)
        XCTAssertEqual(XCTWaiter.wait(for: [formClosed], timeout: 8), .completed, "Add item form did not close")
        snap("05b-add-item-submitted")
        let toast = app.staticTexts["装备已添加"].firstMatch
        let toastGone = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: toast)
        _ = XCTWaiter.wait(for: [toastGone], timeout: 8)
        scrollTo(added)
        XCTAssertTrue(isInVisibleContent(added), "Added item is not fully visible: \(added.frame)")
        snap("06-item-added")

        app.terminate()
        app.launch()
        XCTAssertTrue(waitForChecklist(), "Checklist did not render after relaunch")
        sleep(1)
        snap("07-after-relaunch")
        dumpHierarchy("hierarchy-after-relaunch")

        let persistedTarget = element(labeled: targetLabel)
        XCTAssertTrue(persistedTarget.waitForExistence(timeout: 10), "Checked item \(targetLabel) missing after relaunch")
        scrollTo(persistedTarget)
        XCTAssertEqual(persistedTarget.value as? String, "1", "Checked item \(targetLabel) did not persist across relaunch")
        snap("08-after-relaunch-checked-item")

        let persistedAdded = element(labeled: "勾选 " + addedItem)
        XCTAssertTrue(persistedAdded.waitForExistence(timeout: 10), "Added item did not persist across relaunch")
        scrollTo(persistedAdded)
        snap("09-after-relaunch-added-item")

        // Layout checks on the rendered screen. Accessibility frames can include clipped elements,
        // so inspect the pixels in the status-bar and dock areas.
        let dockNav = app.buttons["清单"]
        XCTAssertTrue(dockNav.exists && dockNav.isHittable, "Bottom dock is missing")

        func flatten(_ snapshot: XCUIElementSnapshot) -> [XCUIElementSnapshot] {
            var result = [snapshot]
            for child in snapshot.children { result.append(contentsOf: flatten(child)) }
            return result
        }
        func dragPage(_ distance: CGFloat) {
            // Positive distance scrolls the content upward.
            let h = app.frame.height
            let d = max(-h * 0.4, min(h * 0.4, distance))
            let startY = h * 0.5 + d / 2
            let start = app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: app.frame.midX, dy: startY))
            let end = app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: app.frame.midX, dy: startY - d))
            start.press(forDuration: 0.05, thenDragTo: end, withVelocity: .slow, thenHoldForDuration: 0.2)
        }
        let checklistBoxes = flatten(try app.snapshot()).filter { $0.label.hasPrefix("勾选 ") }
        XCTAssertFalse(checklistBoxes.isEmpty, "No checklist items found")
        let lastLabel = checklistBoxes.last?.label ?? "勾选 烘鞋器"
        let lastItem = element(labeled: lastLabel)
        for _ in 0..<12 {
            guard lastItem.exists else { app.swipeUp(); continue }
            let frame = lastItem.frame
            let desired = dockNav.frame.minY - 110
            let delta = frame.minY - desired
            if frame.minY > app.frame.height * 0.35 && frame.maxY < dockNav.frame.minY - 8 { break }
            dragPage(delta)
        }
        sleep(1)
        snap("11-scrolled-for-dock-check")
        XCTAssertTrue(lastItem.exists, "Last checklist item \(lastLabel) missing")
        XCTAssertTrue(dockNav.exists && dockNav.isHittable, "Bottom dock is missing after scrolling")
        let lastVisible = lastItem.frame.minY >= 0 && lastItem.frame.maxY <= dockNav.frame.minY - 4 && lastItem.isHittable
        if !lastVisible { snap("defect-dock-covers-last-item") }
        XCTAssertTrue(lastVisible, "Last checklist item is not visible above the bottom dock: item \(lastItem.frame), dock \(dockNav.frame.minY)")

        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let statusBar = springboard.statusBars.firstMatch
        let measuredStatus = statusBar.exists ? statusBar.frame.maxY : 0
        // Check the lower part of the status bar too; iPhone 17 Pro has a 62 pt top inset.
        let safeTop: CGFloat = max(measuredStatus, app.frame.height >= 852 ? 54 : 20)

        func coloredPixels(in regions: [CGRect]) -> Int {
            guard let cg = captureScreen("safe-area-pixels").cgImage else {
                XCTFail("Could not read screenshot")
                return Int.max
            }
            let w = cg.width, h = cg.height
            var pixels = [UInt8](repeating: 0, count: w * h * 4)
            pixels.withUnsafeMutableBytes { buffer in
                let context = CGContext(data: buffer.baseAddress, width: w, height: h, bitsPerComponent: 8,
                                        bytesPerRow: w * 4, space: CGColorSpaceCreateDeviceRGB(),
                                        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue | CGBitmapInfo.byteOrder32Big.rawValue)
                context?.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
            }
            let scale = CGFloat(w) / app.frame.width
            var count = 0
            for region in regions {
                let x0 = max(0, Int(region.minX * scale)), x1 = min(w - 1, Int(region.maxX * scale))
                let y0 = max(0, Int(region.minY * scale)), y1 = min(h - 1, Int(region.maxY * scale))
                if x0 > x1 || y0 > y1 { continue }
                for y in stride(from: y0, through: y1, by: 3) {
                    for x in stride(from: x0, through: x1, by: 3) {
                        let i = (y * w + x) * 4
                        let r = Int(pixels[i]), g = Int(pixels[i + 1]), b = Int(pixels[i + 2])
                        if max(r, max(g, b)) - min(r, min(g, b)) > 30 { count += 1 }
                    }
                }
            }
            return count
        }

        // Scroll a colored overview card toward the top so the status-bar check exercises the defect.
        app.buttons["清单"].tap()
        sleep(1)
        let yellowCard = app.staticTexts["行李与证件"].firstMatch
        // The overview card and the checklist group share this label; pick the upper one.
        for _ in 0..<10 {
            let candidates = flatten(try app.snapshot()).filter { $0.elementType == .staticText && $0.label == "行李与证件" }
            let candidateY = candidates.map { $0.frame.midY }.min(by: { abs($0 - 20) < abs($1 - 20) })
            guard let y = candidateY else {
                if yellowCard.exists { break }
                app.swipeDown()
                continue
            }
            let delta = y - 15
            if abs(delta) < 30 { break }
            dragPage(delta)
        }
        sleep(1)
        snap("12-scrolled-for-safe-area-check")
        let topColored = coloredPixels(in: [CGRect(x: 0, y: 0, width: app.frame.width, height: safeTop - 2)])
        if topColored > 20 { snap("defect-content-under-status-bar") }
        XCTAssertLessThanOrEqual(topColored, 20, "Content is drawn under the status bar (\(topColored) colored pixels above y=\(safeTop))")

        let dockTop = dockNav.frame.minY - 4
        let bottomColored = coloredPixels(in: [
            CGRect(x: 0, y: dockTop + 2, width: 16, height: app.frame.height - dockTop - 2),
            CGRect(x: app.frame.width - 16, y: dockTop + 2, width: 16, height: app.frame.height - dockTop - 2),
            CGRect(x: 0, y: app.frame.height - 30, width: app.frame.width, height: 30)
        ])
        XCTAssertLessThanOrEqual(bottomColored, 20, "Content is drawn in the bottom dock area (\(bottomColored) colored pixels)")

        let assistant = app.buttons["助手"]
        if assistant.exists && assistant.isHittable {
            assistant.tap()
            sleep(1)
            snap("10-assistant-panel")
        }
    }
}
