import Foundation
import CoreBluetooth
import Combine

/// Bluetooth de l'appli (CoreBluetooth). Reçoit les demandes de la page (bluetooth-polyfill.js)
/// et lui renvoie réponses et données. Un seul boîtier connecté à la fois.
final class BLEBridge: NSObject, ObservableObject {
    struct Found: Identifiable, Equatable {
        let id: UUID
        var name: String
        var rssi: Int
    }
    struct Filter {
        let name: String?
        let namePrefix: String?
        let services: [String]
    }

    /// Liste du sélecteur d'appareil (affiché par ContentView)
    @Published var picking = false
    @Published var found: [Found] = []
    @Published var bluetoothOff = false

    /// Envoi d'un script à la page (branché par WebView)
    var send: (String) -> Void = { _ in }

    private var central: CBCentralManager?
    private var whenReady: [() -> Void] = []
    private var pickId: Int?
    private var pickAll = false
    private var pickFilters: [Filter] = []
    private var seen: [UUID: CBPeripheral] = [:]

    private var periph: CBPeripheral?
    private var connectId: Int?
    private var pendingChars = 0
    private var notifyWait: [String: [Int]] = [:]
    private var writeWait: [String: [Int]] = [:]
    private var noRespQueue: [(Data, CBCharacteristic, Int)] = []
    private var readWait: [String: [Int]] = [:]

    // MARK: - UUID au format de la page (128 bits en minuscules)
    static func norm(_ u: CBUUID) -> String {
        let s = u.uuidString.lowercased()
        if s.count == 4 { return "0000" + s + "-0000-1000-8000-00805f9b34fb" }
        if s.count == 8 { return s + "-0000-1000-8000-00805f9b34fb" }
        return s
    }
    private static func key(_ c: CBCharacteristic) -> String {
        (c.service.map { norm($0.uuid) } ?? "") + "|" + norm(c.uuid)
    }

    // MARK: - Messages de la page
    func handle(_ m: [String: Any]) {
        guard let id = m["id"] as? Int, let op = m["op"] as? String else { return }
        switch op {
        case "request":
            let filters = (m["filters"] as? [[String: Any]] ?? []).map {
                Filter(name: $0["name"] as? String, namePrefix: $0["namePrefix"] as? String, services: $0["services"] as? [String] ?? [])
            }
            request(id: id, all: m["all"] as? Bool ?? false, filters: filters)
        case "connect":
            connect(id: id, dev: m["dev"] as? String ?? "")
        case "disconnect":
            if let p = periph { central?.cancelPeripheralConnection(p) }
            reply(id, nil)
        case "notify":
            guard let c = char(m) else { return fail(id, "NotFoundError", "Caractéristique introuvable.") }
            notifyWait[Self.key(c), default: []].append(id)
            periph?.setNotifyValue(m["on"] as? Bool ?? true, for: c)
        case "write":
            guard let c = char(m), let p = periph else { return fail(id, "NetworkError", "Boîtier déconnecté.") }
            let data = Data((m["d"] as? [Int] ?? []).map { UInt8(truncatingIfNeeded: $0) })
            if (m["mode"] as? String) == "noresp" {
                noRespQueue.append((data, c, id))
                pumpNoResp()
            } else {
                writeWait[Self.key(c), default: []].append(id)
                p.writeValue(data, for: c, type: .withResponse)
            }
        case "read":
            guard let c = char(m), let p = periph else { return fail(id, "NetworkError", "Boîtier déconnecté.") }
            readWait[Self.key(c), default: []].append(id)
            p.readValue(for: c)
        default:
            fail(id, "NotSupportedError", "Opération inconnue : \(op)")
        }
    }

    private func char(_ m: [String: Any]) -> CBCharacteristic? {
        guard let s = m["s"] as? String, let c = m["c"] as? String, let p = periph,
              p.identifier.uuidString == (m["dev"] as? String) else { return nil }
        return p.services?.first { Self.norm($0.uuid) == s }?.characteristics?.first { Self.norm($0.uuid) == c }
    }

    // MARK: - Réponses à la page
    private func js(_ v: Any?) -> String {
        guard let v = v else { return "null" }
        if let d = try? JSONSerialization.data(withJSONObject: [v]), let s = String(data: d, encoding: .utf8) {
            return String(s.dropFirst().dropLast())
        }
        return "null"
    }
    private func reply(_ id: Int, _ result: Any?) {
        send("window.__bleNative&&__bleNative.reply(\(id),null,\(js(result)))")
    }
    private func fail(_ id: Int, _ name: String, _ msg: String) {
        send("window.__bleNative&&__bleNative.reply(\(id),\(js(["name": name, "message": msg])),null)")
    }

    // MARK: - Choix de l'appareil
    private func withCentral(_ f: @escaping () -> Void) {
        if central == nil {
            central = CBCentralManager(delegate: self, queue: .main)
        }
        if central?.state == .poweredOn { f() } else { whenReady.append(f) }
    }

    private func request(id: Int, all: Bool, filters: [Filter]) {
        if let old = pickId { fail(old, "NotFoundError", "Recherche remplacée.") }
        pickId = id; pickAll = all; pickFilters = filters
        found = []; seen = [:]
        picking = true
        withCentral { [weak self] in
            guard let self = self, self.picking else { return }
            self.central?.scanForPeripherals(withServices: nil, options: [CBCentralManagerScanOptionAllowDuplicatesKey: true])
        }
    }

    private func matches(_ name: String?, _ services: [String]) -> Bool {
        if pickAll { return true }
        return pickFilters.contains { f in
            if let n = f.name, n != name { return false }
            if let p = f.namePrefix, !(name ?? "").hasPrefix(p) { return false }
            if !f.services.isEmpty, !f.services.allSatisfy({ services.contains($0) }) { return false }
            return f.name != nil || f.namePrefix != nil || !f.services.isEmpty
        }
    }

    /// Appelé par le sélecteur : nil = annulé
    func choose(_ dev: UUID?) {
        central?.stopScan()
        picking = false
        guard let id = pickId else { return }
        pickId = nil
        guard let dev = dev, let p = seen[dev] else {
            return fail(id, "NotFoundError", "User cancelled the requestDevice() chooser.")
        }
        reply(id, ["id": p.identifier.uuidString, "name": p.name ?? found.first { $0.id == dev }?.name ?? ""])
    }

    // MARK: - Connexion
    private func connect(id: Int, dev: String) {
        withCentral { [weak self] in
            guard let self = self, let c = self.central else { return }
            guard let uuid = UUID(uuidString: dev),
                  let p = self.seen[uuid] ?? c.retrievePeripherals(withIdentifiers: [uuid]).first else {
                return self.fail(id, "NotFoundError", "Appareil introuvable.")
            }
            if let old = self.periph, old !== p { c.cancelPeripheralConnection(old) }
            self.periph = p
            p.delegate = self
            self.connectId = id
            c.connect(p, options: nil)
            // le boîtier ne répond pas : on abandonne au bout de 15 s
            DispatchQueue.main.asyncAfter(deadline: .now() + 15) { [weak self] in
                guard let self = self, self.connectId == id else { return }
                self.connectId = nil
                c.cancelPeripheralConnection(p)
                self.fail(id, "NetworkError", "Le boîtier ne répond pas. Il est bien branché et le contact mis ?")
            }
        }
    }

    private func finishConnect() {
        guard let id = connectId, let p = periph else { return }
        connectId = nil
        let svcs: [[String: Any]] = (p.services ?? []).map { s in
            ["uuid": Self.norm(s.uuid), "chars": (s.characteristics ?? []).map { c -> [String: Any] in
                let q = c.properties
                return ["uuid": Self.norm(c.uuid), "props": [
                    "broadcast": q.contains(.broadcast), "read": q.contains(.read),
                    "writeWithoutResponse": q.contains(.writeWithoutResponse), "write": q.contains(.write),
                    "notify": q.contains(.notify), "indicate": q.contains(.indicate)]]
            }]
        }
        reply(id, svcs)
    }

    private func pumpNoResp() {
        guard let p = periph else { return }
        while let (data, c, id) = noRespQueue.first, p.canSendWriteWithoutResponse {
            noRespQueue.removeFirst()
            p.writeValue(data, for: c, type: .withoutResponse)
            reply(id, nil)
        }
    }

    private func dropAll(_ msg: String) {
        let ids = notifyWait.values.flatMap { $0 } + writeWait.values.flatMap { $0 } + readWait.values.flatMap { $0 } + noRespQueue.map { $0.2 }
        notifyWait = [:]; writeWait = [:]; readWait = [:]; noRespQueue = []
        for id in ids { fail(id, "NetworkError", msg) }
    }
}

// MARK: - CBCentralManagerDelegate
extension BLEBridge: CBCentralManagerDelegate {
    func centralManagerDidUpdateState(_ c: CBCentralManager) {
        bluetoothOff = c.state == .poweredOff || c.state == .unauthorized
        if c.state == .poweredOn {
            let l = whenReady; whenReady = []
            l.forEach { $0() }
        } else if c.state != .unknown && c.state != .resetting {
            whenReady = []
            if let id = connectId { connectId = nil; fail(id, "NetworkError", "Bluetooth désactivé ou non autorisé pour l'appli.") }
            if let p = periph { let dev = p.identifier.uuidString; periph = nil
                dropAll("Bluetooth coupé."); send("window.__bleNative&&__bleNative.disconnected('\(dev)')") }
        }
    }

    func centralManager(_ c: CBCentralManager, didDiscover p: CBPeripheral, advertisementData ad: [String: Any], rssi: NSNumber) {
        guard picking else { return }
        let name = (ad[CBAdvertisementDataLocalNameKey] as? String) ?? p.name
        let svcs = ((ad[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID]) ?? []).map(Self.norm)
        guard matches(name, svcs) else { return }
        seen[p.identifier] = p
        let r = rssi.intValue == 127 ? -100 : rssi.intValue
        if let i = found.firstIndex(where: { $0.id == p.identifier }) {
            if abs(found[i].rssi - r) > 4 || (found[i].name.isEmpty && name != nil) {
                found[i].rssi = r; if let n = name { found[i].name = n }
            }
        } else {
            found.append(Found(id: p.identifier, name: name ?? "", rssi: r))
        }
    }

    func centralManager(_ c: CBCentralManager, didConnect p: CBPeripheral) {
        p.discoverServices(nil)
    }

    func centralManager(_ c: CBCentralManager, didFailToConnect p: CBPeripheral, error: Error?) {
        if let id = connectId { connectId = nil; fail(id, "NetworkError", error?.localizedDescription ?? "Connexion impossible.") }
    }

    func centralManager(_ c: CBCentralManager, didDisconnectPeripheral p: CBPeripheral, error: Error?) {
        guard p === periph else { return }
        if let id = connectId { connectId = nil; fail(id, "NetworkError", "Le boîtier s'est déconnecté.") }
        dropAll("Le boîtier s'est déconnecté.")
        send("window.__bleNative&&__bleNative.disconnected('\(p.identifier.uuidString)')")
    }
}

// MARK: - CBPeripheralDelegate
extension BLEBridge: CBPeripheralDelegate {
    func peripheral(_ p: CBPeripheral, didDiscoverServices error: Error?) {
        let svcs = p.services ?? []
        pendingChars = svcs.count
        if svcs.isEmpty { finishConnect() }
        for s in svcs { p.discoverCharacteristics(nil, for: s) }
    }

    func peripheral(_ p: CBPeripheral, didDiscoverCharacteristicsFor s: CBService, error: Error?) {
        pendingChars -= 1
        if pendingChars <= 0 { finishConnect() }
    }

    func peripheral(_ p: CBPeripheral, didUpdateNotificationStateFor c: CBCharacteristic, error: Error?) {
        let k = Self.key(c)
        guard var l = notifyWait[k], !l.isEmpty else { return }
        let id = l.removeFirst(); notifyWait[k] = l
        if let e = error { fail(id, "NetworkError", e.localizedDescription) } else { reply(id, nil) }
    }

    func peripheral(_ p: CBPeripheral, didWriteValueFor c: CBCharacteristic, error: Error?) {
        let k = Self.key(c)
        guard var l = writeWait[k], !l.isEmpty else { return }
        let id = l.removeFirst(); writeWait[k] = l
        if let e = error { fail(id, "NetworkError", e.localizedDescription) } else { reply(id, nil) }
    }

    func peripheralIsReady(toSendWriteWithoutResponse p: CBPeripheral) {
        pumpNoResp()
    }

    func peripheral(_ p: CBPeripheral, didUpdateValueFor c: CBCharacteristic, error: Error?) {
        let k = Self.key(c), bytes = [UInt8](c.value ?? Data())
        if var l = readWait[k], !l.isEmpty {
            let id = l.removeFirst(); readWait[k] = l
            if let e = error { fail(id, "NetworkError", e.localizedDescription) } else { reply(id, bytes.map { Int($0) }) }
            return
        }
        guard error == nil, let s = c.service else { return }
        let arr = bytes.map { String($0) }.joined(separator: ",")
        send("window.__bleNative&&__bleNative.value('\(p.identifier.uuidString)','\(Self.norm(s.uuid))','\(Self.norm(c.uuid))',[\(arr)])")
    }
}
