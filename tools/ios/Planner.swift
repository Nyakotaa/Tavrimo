import BackgroundTasks

final class TavrimoController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(PlannerIOS())
    }
}

@objc(PlannerIOS)
public final class PlannerIOS: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PlannerIOS"
    public let jsName = "PlannerIOS"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name:"background",returnType:CAPPluginReturnPromise),
        CAPPluginMethod(name:"backup",returnType:CAPPluginReturnPromise)
    ]
    @objc func background(_ call:CAPPluginCall) {
        DispatchQueue.main.async {
            let group = call.getString("id") ?? ""
            ScheduleRefresh.change(group)
            let prefs = UserDefaults.standard
            call.resolve(["weeks":prefs.string(forKey:"scheduleCache") ?? "[]",
                          "at":prefs.double(forKey:"scheduleDate"),
                          "allowed":UIApplication.shared.backgroundRefreshStatus == .available])
        }
    }
    @objc func backup(_ call:CAPPluginCall) {
        DispatchQueue.main.async {
            guard let vc = self.bridge?.viewController, let json = call.getString("json") else {call.reject("backup");return}
            let url = FileManager.default.temporaryDirectory.appendingPathComponent("Tavrimo-\(Int(Date().timeIntervalSince1970)).json")
            do { try Data(json.utf8).write(to:url,options:[.atomic,.completeFileProtection]) }
            catch {call.reject("write");return}
            let sheet = UIActivityViewController(activityItems:[url],applicationActivities:nil)
            sheet.popoverPresentationController?.sourceView = vc.view
            sheet.popoverPresentationController?.sourceRect = CGRect(x:vc.view.bounds.midX,y:vc.view.bounds.midY,width:1,height:1)
            sheet.completionWithItemsHandler = { _,done,_,error in
                try? FileManager.default.removeItem(at:url)
                if error != nil {call.reject("share")} else {call.resolve(["saved":done])}
            }
            vc.present(sheet,animated:true)
        }
    }
}

enum ScheduleRefresh {
    static let key = "app.tavrimo.planner.schedule"
    static let prefs = UserDefaults.standard
    static var group:String { prefs.string(forKey:"scheduleGroup") ?? "" }
    static func register() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier:key,using:.main) { task in
            let id = group
            guard !id.isEmpty else {task.setTaskCompleted(success:false);return}
            submit()
            let job = Task { @MainActor in
                var rows = [[String:Any]]()
                for offset in 0...1 {
                    if Task.isCancelled || group != id {break}
                    var url = URLComponents(string:"https://tavrimo-rea-sync.onrender.com/api/campus/week")!
                    url.queryItems = [URLQueryItem(name:"id",value:id),URLQueryItem(name:"offset",value:String(offset))]
                    do {
                        let (data,res) = try await URLSession.shared.data(for: URLRequest(url:url.url!,timeoutInterval:11))
                        guard (res as? HTTPURLResponse)?.statusCode == 200, data.count < 450000,
                              let week = try JSONSerialization.jsonObject(with:data) as? [String:Any],
                              week["days"] is [Any], week["stale"] as? Bool != true else {continue}
                        rows.append(week)
                    } catch {continue}
                }
                guard !Task.isCancelled, group == id, !rows.isEmpty,
                      let bytes = try? JSONSerialization.data(withJSONObject:rows) else {task.setTaskCompleted(success:false);return}
                prefs.set(String(decoding:bytes,as:UTF8.self),forKey:"scheduleCache")
                prefs.set(Date().timeIntervalSince1970*1000,forKey:"scheduleDate")
                task.setTaskCompleted(success:true)
            }
            task.expirationHandler = { job.cancel() }
        }
    }
    static func change(_ id:String) {
        if id != group {
            prefs.removeObject(forKey:"scheduleCache")
            prefs.removeObject(forKey:"scheduleDate")
            prefs.set(id,forKey:"scheduleGroup")
        }
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier:key)
        if !id.isEmpty {submit()}
    }
    static func submit() {
        let request = BGAppRefreshTaskRequest(identifier:key)
        request.earliestBeginDate = Date(timeIntervalSinceNow:3600)
        try? BGTaskScheduler.shared.submit(request)
    }
}
