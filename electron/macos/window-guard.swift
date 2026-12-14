import AppKit
import ApplicationServices
import Foundation

struct TargetRegion {
    let left: CGFloat
    let top: CGFloat
    let right: CGFloat
    let bottom: CGFloat
    let height: CGFloat
}

final class WindowGuard {
    private var target: TargetRegion?
    private var observers: [pid_t: AXObserver] = [:]
    private var debounceWork: DispatchWorkItem?
    private var promptedPermission = false

    func start() {
        let workspace = NSWorkspace.shared.notificationCenter
        workspace.addObserver(
            forName: NSWorkspace.didActivateApplicationNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.scheduleClamp()
        }
        workspace.addObserver(
            forName: NSWorkspace.didLaunchApplicationNotification,
            object: nil,
            queue: .main
        ) { [weak self] note in
            if let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication {
                self?.attachObserver(to: app)
            }
            self?.scheduleClamp()
        }
        workspace.addObserver(
            forName: NSWorkspace.didTerminateApplicationNotification,
            object: nil,
            queue: .main
        ) { [weak self] note in
            if let app = note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication {
                self?.detachObserver(pid: app.processIdentifier)
            }
        }
    }

    func reserve(left: CGFloat, top: CGFloat, right: CGFloat, bottom: CGFloat, height: CGFloat) {
        let clampedHeight = max(1, height)
        target = TargetRegion(left: left, top: top, right: right, bottom: bottom, height: clampedHeight)

        let trusted = ensureAccessibilityPermission()
        if trusted {
            attachAllObservers()
            clampAllWindows()
        }
        emitJson("{\"event\":\"reserved\",\"left\":\(Int(left)),\"top\":\(Int(bottom - clampedHeight)),\"right\":\(Int(right)),\"bottom\":\(Int(bottom))}")
    }

    func release(emitEvent: Bool) {
        target = nil
        debounceWork?.cancel()
        detachAllObservers()
        if emitEvent {
            emitJson("{\"event\":\"released\"}")
        }
    }

    private func ensureAccessibilityPermission() -> Bool {
        if AXIsProcessTrusted() {
            return true
        }
        if !promptedPermission {
            promptedPermission = true
            let opts = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
            let granted = AXIsProcessTrustedWithOptions(opts)
            emitJson("{\"event\":\"permission\",\"granted\":\(granted ? "true" : "false")}")
            return granted
        }
        return false
    }

    private func attachAllObservers() {
        for app in NSWorkspace.shared.runningApplications {
            if app.activationPolicy == .regular && app.processIdentifier != getpid() {
                attachObserver(to: app)
            }
        }
    }

    private func attachObserver(to app: NSRunningApplication) {
        let pid = app.processIdentifier
        if observers[pid] != nil || app.activationPolicy != .regular || pid == getpid() {
            return
        }
        var observerRef: AXObserver?
        let callback: AXObserverCallback = { _, _, _, refcon in
            guard let refcon = refcon else { return }
            let guardObj = Unmanaged<WindowGuard>.fromOpaque(refcon).takeUnretainedValue()
            DispatchQueue.main.async {
                guardObj.scheduleClamp()
            }
        }
        let err = AXObserverCreate(pid, callback, &observerRef)
        guard err == .success, let observer = observerRef else { return }

        let appElem = AXUIElementCreateApplication(pid)
        let refcon = Unmanaged.passUnretained(self).toOpaque()
        let notifications = [
            kAXWindowMovedNotification as CFString,
            kAXWindowResizedNotification as CFString,
            kAXFocusedWindowChangedNotification as CFString,
            kAXWindowCreatedNotification as CFString,
        ]
        for notif in notifications {
            AXObserverAddNotification(observer, appElem, notif, refcon)
        }
        CFRunLoopAddSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(observer), .defaultMode)
        observers[pid] = observer
    }

    private func detachObserver(pid: pid_t) {
        guard let observer = observers.removeValue(forKey: pid) else { return }
        CFRunLoopRemoveSource(CFRunLoopGetMain(), AXObserverGetRunLoopSource(observer), .defaultMode)
    }

    private func detachAllObservers() {
        for pid in Array(observers.keys) {
            detachObserver(pid: pid)
        }
    }

    private func scheduleClamp() {
        guard target != nil else { return }
        debounceWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            self?.clampAllWindows()
        }
        debounceWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.03, execute: work)
    }

    private func clampAllWindows() {
        guard let region = target, AXIsProcessTrusted() else { return }
        let reserveTop = region.bottom - region.height

        for app in NSWorkspace.shared.runningApplications {
            guard app.activationPolicy == .regular, app.processIdentifier != getpid() else { continue }
            let appElem = AXUIElementCreateApplication(app.processIdentifier)
            var windowsRef: CFTypeRef?
            guard AXUIElementCopyAttributeValue(appElem, kAXWindowsAttribute as CFString, &windowsRef) == .success,
                  let windows = windowsRef as? [AXUIElement] else {
                continue
            }

            for win in windows {
                if isFullscreen(win) || isMinimized(win) { continue }
                guard let pos = getPoint(win, kAXPositionAttribute as CFString),
                      let size = getSize(win, kAXSizeAttribute as CFString) else {
                    continue
                }

                let winCenterX = pos.x + size.width * 0.5
                let winCenterY = pos.y + size.height * 0.5
                if winCenterX < region.left || winCenterX > region.right ||
                   winCenterY < region.top || winCenterY > region.bottom {
                    continue
                }

                let overlap = (pos.y + size.height) - reserveTop
                if overlap <= 1 { continue }

                let availableHeight = max(120, reserveTop - max(region.top, pos.y))
                var nextSize = CGSize(width: size.width, height: availableHeight)
                if let sizeVal = AXValueCreate(.cgSize, &nextSize) {
                    AXUIElementSetAttributeValue(win, kAXSizeAttribute as CFString, sizeVal)
                }

                if let updatedPos = getPoint(win, kAXPositionAttribute as CFString),
                   let updatedSize = getSize(win, kAXSizeAttribute as CFString) {
                    let remainingOverlap = (updatedPos.y + updatedSize.height) - reserveTop
                    if remainingOverlap > 1 {
                        let newY = max(region.top, reserveTop - updatedSize.height)
                        var nextPos = CGPoint(x: updatedPos.x, y: newY)
                        if let posVal = AXValueCreate(.cgPoint, &nextPos) {
                            AXUIElementSetAttributeValue(win, kAXPositionAttribute as CFString, posVal)
                        }
                    }
                }
            }
        }
    }

    private func isFullscreen(_ win: AXUIElement) -> Bool {
        var val: CFTypeRef?
        if AXUIElementCopyAttributeValue(win, "AXFullScreen" as CFString, &val) == .success,
           let flag = val as? Bool {
            return flag
        }
        return false
    }

    private func isMinimized(_ win: AXUIElement) -> Bool {
        var val: CFTypeRef?
        if AXUIElementCopyAttributeValue(win, kAXMinimizedAttribute as CFString, &val) == .success,
           let flag = val as? Bool {
            return flag
        }
        return false
    }

    private func getPoint(_ win: AXUIElement, _ attr: CFString) -> CGPoint? {
        var ref: CFTypeRef?
        guard AXUIElementCopyAttributeValue(win, attr, &ref) == .success,
              let val = ref, CFGetTypeID(val) == AXValueGetTypeID() else {
            return nil
        }
        var pt = CGPoint.zero
        return AXValueGetValue(val as! AXValue, .cgPoint, &pt) ? pt : nil
    }

    private func getSize(_ win: AXUIElement, _ attr: CFString) -> CGSize? {
        var ref: CFTypeRef?
        guard AXUIElementCopyAttributeValue(win, attr, &ref) == .success,
              let val = ref, CFGetTypeID(val) == AXValueGetTypeID() else {
            return nil
        }
        var sz = CGSize.zero
        return AXValueGetValue(val as! AXValue, .cgSize, &sz) ? sz : nil
    }
}

func emitJson(_ line: String) {
    print(line)
    fflush(stdout)
}

let guardObj = WindowGuard()
guardObj.start()

DispatchQueue.global(qos: .userInitiated).async {
    while let rawLine = readLine(strippingNewline: true) {
        let trimmed = rawLine.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { continue }
        guard let data = trimmed.data(using: .utf8),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let cmd = json["cmd"] as? String else {
            continue
        }

        DispatchQueue.main.async {
            switch cmd {
            case "reserve":
                if let left = json["left"] as? Double,
                   let top = json["top"] as? Double,
                   let right = json["right"] as? Double,
                   let bottom = json["bottom"] as? Double,
                   let height = json["height"] as? Double {
                    guardObj.reserve(left: left, top: top, right: right, bottom: bottom, height: height)
                }
            case "release":
                guardObj.release(emitEvent: true)
            case "quit":
                guardObj.release(emitEvent: false)
                exit(0)
            default:
                break
            }
        }
    }

    DispatchQueue.main.async {
        guardObj.release(emitEvent: false)
        exit(0)
    }
}

emitJson("{\"event\":\"ready\"}")
RunLoop.main.run()
