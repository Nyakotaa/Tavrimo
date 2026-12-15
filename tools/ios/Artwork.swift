import Foundation
import CoreGraphics
import ImageIO

let folder = "ios/App/App/Assets.xcassets/"
let origin = URL(fileURLWithPath:"assets/branding/tavrimo-cup-mark.png") as CFURL
guard let source = CGImageSourceCreateWithURL(origin,nil),
      let cup = CGImageSourceCreateImageAtIndex(source,0,nil) else {
    fatalError("Missing cup artwork")
}
func draw(_ size:Int, _ mark:CGFloat, _ path:String) {
    let output = URL(fileURLWithPath:folder+path) as CFURL
    guard let ctx = CGContext(data:nil,width:size,height:size,bitsPerComponent:8,bytesPerRow:4*size,
            space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.noneSkipLast.rawValue),
          let dest = CGImageDestinationCreateWithURL(output,"public.png" as CFString,1,nil) else {
        fatalError("Cannot create artwork at "+path)
    }
    ctx.interpolationQuality = .none
    ctx.setFillColor(red:16/255,green:22/255,blue:24/255,alpha:1)
    let side = CGFloat(size)
    ctx.fill(CGRect(x:0,y:0,width:side,height:side))
    let width = mark * CGFloat(cup.width) / CGFloat(cup.height)
    ctx.draw(cup,in:CGRect(x:(side-width)/2,y:(side-mark)/2,width:width,height:mark))
    guard let image = ctx.makeImage() else { fatalError("Empty artwork") }
    CGImageDestinationAddImage(dest,image,nil)
    if !CGImageDestinationFinalize(dest) { fatalError("Could not save artwork") }
}
draw(1024,585,"AppIcon.appiconset/AppIcon-512@2x.png")
for suffix in ["","-1","-2"] {
    draw(2732,300,"Splash.imageset/splash-2732x2732"+suffix+".png")
}
