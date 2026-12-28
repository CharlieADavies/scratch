import XCTest

/// Runs the extension in real Safari, in the iOS Simulator: switches it on, allows it on
/// Vinted, hides a brand from the popup and checks that brand's items leave the page.
///
/// scripts/test-safari.sh builds the app that carries the extension, installs it in the
/// simulator and then runs this. Nothing here needs resetting between runs: each step
/// that is already done (extension on, site allowed, cookies answered) is skipped.
final class SafariExtensionTests: XCTestCase {
    private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    private let container = XCUIApplication(bundleIdentifier: "com.charlieadavies.Vinted-Brand-Filter")
    private let extensionName = "Vinted Brand Filter"
    private let searchURL = URL(string: "https://www.vinted.co.uk/catalog?search_text=jumper")!

    override func setUp() {
        continueAfterFailure = false
    }

    func testHidingABrandRemovesItsItems() throws {
        // Safari only lists an extension once its app has been opened.
        container.launch()
        XCTAssertTrue(container.wait(for: .runningForeground, timeout: 30))

        safari.launch()
        XCUIDevice.shared.system.open(searchURL)
        XCTAssertTrue(safari.webViews.firstMatch.waitForExistence(timeout: 60), "Vinted did not load")

        // Vinted's cookie dialog covers the page until it is answered.
        let essentialOnly = safari.webViews.buttons["Choose essential"]
        if essentialOnly.waitForExistence(timeout: 20) {
            essentialOnly.tap()
        }

        openPopup()

        // Start from an empty list, in case an earlier run left a brand hidden.
        let clearAll = safari.webViews.buttons["Clear all"]
        if clearAll.exists {
            clearAll.tap()
        }

        // The popup lists the brands on the page, each with a "Hide <brand>" button.
        let hideButtons = safari.webViews.buttons.matching(
            NSPredicate(format: "label BEGINSWITH 'Hide ' AND label != 'Hide Other'"))
        XCTAssertTrue(hideButtons.firstMatch.waitForExistence(timeout: 30),
                      "The popup listed no brands, so the extension did not run on the page")
        let brand = String(hideButtons.firstMatch.label.dropFirst("Hide ".count))
        let brandOnPage = safari.webViews.staticTexts.matching(NSPredicate(format: "label == %@", brand))
        attachScreenshot("1-popup-lists-brands")

        hideButtons.firstMatch.tap()
        XCTAssertTrue(safari.webViews.buttons["Unhide \(brand)"].waitForExistence(timeout: 10))
        let status = safari.webViews.staticTexts.matching(
            NSPredicate(format: "label MATCHES '[0-9]+ items? hidden on this page'")).firstMatch
        XCTAssertTrue(status.waitForExistence(timeout: 10), "The popup did not report any hidden items")
        let hiddenCount = Int(status.label.prefix { $0.isNumber }) ?? 0
        XCTAssertGreaterThan(hiddenCount, 0)
        attachScreenshot("2-popup-after-hiding")

        closePopup()
        XCTAssertTrue(waitForCount(of: brandOnPage) { $0 == 0 },
                      "\(brand) items are still on the page after hiding the brand")
        attachScreenshot("3-page-after-hiding")

        openPopup()
        safari.webViews.buttons["Unhide \(brand)"].tap()
        XCTAssertTrue(safari.webViews.staticTexts["No items hidden on this page"].waitForExistence(timeout: 10))
        closePopup()
        XCTAssertTrue(waitForCount(of: brandOnPage) { $0 >= hiddenCount },
                      "\(brand) items did not come back after unhiding the brand")
    }

    /// Open the extension's popup from Safari's page menu, switching the extension on and
    /// allowing it on this site the first time.
    private func openPopup() {
        let pageMenu = safari.buttons["Page Menu"]
        XCTAssertTrue(pageMenu.waitForExistence(timeout: 20))
        pageMenu.tap()

        let menuItem = safari.buttons[extensionName]
        if !menuItem.waitForExistence(timeout: 5) {
            let manage = safari.buttons["Manage Extensions"]
            XCTAssertTrue(manage.waitForExistence(timeout: 10), "Safari does not know the extension")
            manage.tap()
            // The row and the switch inside it share a label, and only the switch itself, at
            // the row's right-hand end, responds to a tap.
            let toggle = safari.switches.matching(identifier: extensionName).firstMatch
            XCTAssertTrue(toggle.waitForExistence(timeout: 10), "Safari does not list the extension")
            if toggle.value as? String != "1" {
                toggle.coordinate(withNormalizedOffset: CGVector(dx: 0.92, dy: 0.5)).tap()
            }
            XCTAssertTrue(waitUntil { toggle.value as? String == "1" }, "The extension did not switch on")
            safari.buttons["Done"].tap()
            pageMenu.tap()
            XCTAssertTrue(menuItem.waitForExistence(timeout: 10), "The extension is not in Safari's page menu")
        }
        menuItem.tap()

        let alwaysAllow = safari.buttons["Always Allow…"]
        if alwaysAllow.waitForExistence(timeout: 5) {
            alwaysAllow.tap()
            let thisWebsite = safari.buttons["Always Allow on This Website"]
            XCTAssertTrue(thisWebsite.waitForExistence(timeout: 10))
            thisWebsite.tap()
        }
        XCTAssertTrue(safari.webViews.staticTexts["ON THIS PAGE"].waitForExistence(timeout: 20),
                      "The extension's popup did not open")
    }

    private func closePopup() {
        safari.buttons["Done"].tap()
        XCTAssertTrue(safari.buttons["Page Menu"].waitForExistence(timeout: 10))
    }

    private func waitForCount(of query: XCUIElementQuery, until accept: @escaping (Int) -> Bool) -> Bool {
        waitUntil { accept(query.count) }
    }

    private func waitUntil(timeout: TimeInterval = 15, _ condition: () -> Bool) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        repeat {
            if condition() { return true }
            Thread.sleep(forTimeInterval: 0.5)
        } while Date() < deadline
        return false
    }

    private func attachScreenshot(_ name: String) {
        let attachment = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
}
