import Cocoa
import WebKit
let app=NSApplication.shared
final class Runner:NSObject, WKNavigationDelegate {
 let web=WKWebView(frame:NSRect(x:0,y:0,width:790,height:500))
 let window=NSWindow(contentRect:NSRect(x:0,y:0,width:790,height:500),styleMask:[.titled],backing:.buffered,defer:false)
 func run() {
  window.contentView=web
  web.navigationDelegate=self
  window.orderBack(nil)
  let url=URL(fileURLWithPath:CommandLine.arguments[1])
  web.loadFileURL(url,allowingReadAccessTo:url.deletingLastPathComponent())
 }
 func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!) {
  let script=try! String(contentsOfFile:CommandLine.arguments[2],encoding:.utf8)
  web.evaluateJavaScript(script){result,error in
   if let error {print(error as NSError);exit(1)}
   print(result ?? "No result");exit(result as? String == "PASS" ? 0 : 1)
  }
 }
}
let runner=Runner()
runner.run()
DispatchQueue.main.asyncAfter(deadline:.now()+20){print("WebKit fixture timeout");exit(2)}
app.run()
