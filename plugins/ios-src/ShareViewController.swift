import UIKit
import UniformTypeIdentifiers
import UserNotifications

class ShareViewController: UIViewController {

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .clear

        guard let ctx = extensionContext else { return }

        let groupID  = "group.com.josehuerta.mp210printer"
        let filename = "pending_print.pdf"
        var done     = false

        let finish: (Bool) -> Void = { saved in
            guard !done else { return }
            done = true

            if saved {
                // Notificación como respaldo si la app no abre automáticamente
                let content = UNMutableNotificationContent()
                content.title = "MP210Printer"
                content.body  = "PDF listo — toca para imprimir"
                content.sound = .default
                let trigger = UNTimeIntervalNotificationTrigger(timeInterval: 1, repeats: false)
                let request = UNNotificationRequest(
                    identifier: "mp210-print", content: content, trigger: trigger
                )
                UNUserNotificationCenter.current().add(request) { _ in
                    // Abrir la app directamente con el URL scheme
                    if let url = URL(string: "mp210printer://print") {
                        ctx.open(url) { _ in
                            ctx.completeRequest(returningItems: [], completionHandler: nil)
                        }
                    } else {
                        ctx.completeRequest(returningItems: [], completionHandler: nil)
                    }
                }
            } else {
                ctx.completeRequest(returningItems: [], completionHandler: nil)
            }
        }

        DispatchQueue.main.asyncAfter(deadline: .now() + 20.0) {
            if !done { finish(false) }
        }

        guard let items = ctx.inputItems as? [NSExtensionItem] else {
            finish(false); return
        }

        // Tipos aceptados en orden de preferencia: PDF nativo, datos genéricos, URL pública
        let candidateTypes = [UTType.pdf.identifier, "public.data", "public.url"]
        var found = false

        outer: for item in items {
            for typeID in candidateTypes {
                for provider in (item.attachments ?? []) {
                    guard provider.hasItemConformingToTypeIdentifier(typeID) else { continue }
                    found = true

                    // loadDataRepresentation carga el PDF en memoria y es más
                    // robusto que loadFileRepresentation cuando el origen es remoto
                    // (Safari inline PDF) o cuando la URL temporal ya expiró.
                    provider.loadDataRepresentation(forTypeIdentifier: typeID) { data, _ in
                        var saved = false
                        if let data = data, !data.isEmpty,
                           let container = FileManager.default.containerURL(
                               forSecurityApplicationGroupIdentifier: groupID) {
                            let dest = container.appendingPathComponent(filename)
                            try? FileManager.default.removeItem(at: dest)
                            saved = (try? data.write(to: dest, options: .atomic)) != nil
                        }
                        DispatchQueue.main.async { finish(saved) }
                    }
                    break outer
                }
            }
        }
        if !found { finish(false) }
    }
}
