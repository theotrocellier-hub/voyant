import SwiftUI

@main
struct OBDiCarApp: App {
    @StateObject private var bridge = BLEBridge()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            WebView(bridge: bridge)
                .ignoresSafeArea()
                .background(Color(red: 0.059, green: 0.071, blue: 0.082).ignoresSafeArea())
                .preferredColorScheme(.dark)
                .statusBarHidden(false)
                .sheet(isPresented: $bridge.picking, onDismiss: { bridge.choose(nil) }) {
                    DevicePicker(bridge: bridge)
                }
        }
        .onChange(of: phase) { p in
            // écran toujours allumé quand l'appli est ouverte (en voiture)
            UIApplication.shared.isIdleTimerDisabled = p == .active
        }
    }
}

/// Choix du boîtier Bluetooth (remplace la fenêtre de Chrome / Bluefy)
struct DevicePicker: View {
    @ObservedObject var bridge: BLEBridge

    private var list: [BLEBridge.Found] {
        bridge.found.sorted { a, b in
            if a.name.isEmpty != b.name.isEmpty { return !a.name.isEmpty }
            return a.rssi > b.rssi
        }
    }

    var body: some View {
        NavigationView {
            List {
                if bridge.bluetoothOff {
                    Section {
                        Label("Bluetooth coupé ou refusé. Active-le dans Réglages › Bluetooth, et autorise-le pour Voyant dans Réglages › Voyant.",
                              systemImage: "exclamationmark.triangle.fill")
                            .foregroundColor(.orange)
                    }
                }
                Section {
                    ForEach(list) { d in
                        Button { bridge.choose(d.id) } label: {
                            HStack(spacing: 14) {
                                Image(systemName: "car.fill").foregroundColor(.red).frame(width: 26)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(d.name.isEmpty ? "Appareil sans nom" : d.name)
                                        .font(.body.weight(.semibold)).foregroundColor(.primary)
                                    Text(signal(d.rssi)).font(.footnote).foregroundColor(.secondary)
                                }
                                Spacer()
                                Image(systemName: "cellularbars", variableValue: level(d.rssi))
                                    .foregroundColor(.secondary)
                            }
                            .padding(.vertical, 6)
                        }
                    }
                } header: {
                    HStack(spacing: 8) {
                        ProgressView()
                        Text("Recherche du boîtier…")
                    }
                } footer: {
                    Text("Branche le boîtier sur la prise OBD et mets le contact. Le Vgate iCar Pro s'appelle « IOS-Vlink ».")
                }
            }
            .navigationTitle("Boîtier OBD")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Annuler") { bridge.choose(nil) }
                }
            }
        }
        .preferredColorScheme(.dark)
    }

    private func level(_ r: Int) -> Double { min(1, max(0, Double(r + 95) / 45)) }
    private func signal(_ r: Int) -> String {
        r > -60 ? "Tout près" : r > -75 ? "Signal correct" : "Signal faible"
    }
}
