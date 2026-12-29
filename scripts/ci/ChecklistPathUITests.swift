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
        // The keyboard covers the sheet's 保存 button; submit from the keyboard's return key, then fall back to 保存.
        let returnKey = app.keyboards.buttons.matching(NSPredicate(format: "label IN %@", ["Return", "return", "换行", "完成", "Done", "go", "Go"])).firstMatch
        if returnKey.exists {
            returnKey.tap()
        } else {
            field.typeText("\n")
        }
        sleep(1)
        let save = app.buttons["保存"].firstMatch
        if save.exists && save.isHittable {
            save.tap()
        }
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

        let assistant = app.buttons["助手"]
        if assistant.exists && assistant.isHittable {
            assistant.tap()
            sleep(1)
            snap("10-assistant-panel")
        }
    }
}
