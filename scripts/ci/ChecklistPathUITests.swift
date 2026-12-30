import XCTest

// Drives the main checklist path in the Snowpack iOS app through accessibility.
// Screenshots are kept as XCTAttachments and exported from the .xcresult bundle by CI.
final class ChecklistPathUITests: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: "com.snowpack.checklist")
    let addedItem = "CI 测试雪蜡"

    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    func snap(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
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

    func scrollTo(_ element: XCUIElement) {
        var tries = 0
        while tries < 8 && !(element.exists && element.isHittable) {
            if element.exists && element.frame.minY < app.frame.midY {
                app.swipeDown()
            } else {
                app.swipeUp()
            }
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
        scrollTo(target)
        target.tap()
        sleep(1)
        let checkedTarget = element(labeled: targetLabel)
        XCTAssertEqual(checkedTarget.value as? String, "1", "Item \(targetLabel) did not become checked")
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
        field.typeText(addedItem)
        snap("05-add-item-filled")
        // Defect check: with the keyboard still up, 保存 must be visible and hittable, and the test taps it.
        let save = app.buttons["保存"].firstMatch
        XCTAssertTrue(save.waitForExistence(timeout: 5), "保存 button missing")
        let keyboardUp = app.keyboards.count > 0
        XCTAssertTrue(keyboardUp, "Keyboard was not up while editing the item name")
        let saveHittable = save.isHittable
        if !saveHittable { snap("defect-save-not-hittable") }
        XCTAssertTrue(saveHittable, "保存 is not hittable while the keyboard is up")
        save.tap()
        snap("05b-add-item-submitted")
        let added = element(labeled: "勾选 " + addedItem)
        XCTAssertTrue(added.waitForExistence(timeout: 10), "Added item did not appear")
        scrollTo(added)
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

        // Defect check: the last checklist item can be scrolled fully above the bottom dock.
        let dock = app.buttons["清单"]
        let items = checkboxes()
        app.swipeUp(); app.swipeUp(); app.swipeUp(); app.swipeUp(); app.swipeUp(); app.swipeUp()
        sleep(1)
        var lastItem: XCUIElement?
        var lastMaxY: CGFloat = -1
        for index in 0..<items.count {
            let item = items.element(boundBy: index)
            if item.exists && item.frame.maxY > lastMaxY && item.frame.minY < app.frame.maxY {
                lastMaxY = item.frame.maxY
                lastItem = item
            }
        }
        snap("11-scrolled-for-dock-check")
        if dock.exists, let lastItem = lastItem {
            let clear = lastItem.frame.maxY <= dock.frame.minY || lastItem.frame.minY >= dock.frame.maxY
            if !clear { snap("defect-dock-covers-last-item") }
            XCTAssertTrue(clear, "Last visible checklist item overlaps the bottom dock: item maxY \(lastItem.frame.maxY), dock minY \(dock.frame.minY)")
        }

        // Defect check: after scrolling, content at the top stays below the status bar / safe area.
        let statusBar = app.statusBars.firstMatch
        let safeTop: CGFloat = statusBar.exists ? statusBar.frame.maxY : 54
        var topContentMinY: CGFloat = app.frame.maxY
        let texts = app.staticTexts
        for index in 0..<min(texts.count, 80) {
            let t = texts.element(boundBy: index)
            if t.exists && t.frame.minY >= 0 && t.frame.minY < topContentMinY && t.frame.height > 0 && t.frame.height < 200 {
                topContentMinY = t.frame.minY
            }
        }
        snap("12-scrolled-for-safe-area-check")
        if topContentMinY < safeTop - 1 { snap("defect-content-under-status-bar") }
        XCTAssertGreaterThanOrEqual(topContentMinY, safeTop - 1, "Content is drawn under the status bar: top content y \(topContentMinY), safe area bottom \(safeTop)")

        let assistant = app.buttons["助手"]
        if assistant.exists && assistant.isHittable {
            assistant.tap()
            sleep(1)
            snap("10-assistant-panel")
        }
    }
}
