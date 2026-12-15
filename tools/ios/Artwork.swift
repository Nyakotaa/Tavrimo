import AppKit
let folder = "ios/App/App/Assets.xcassets/"
let cup = NSImage(contentsOfFile:"assets/branding/tavrimo-cup-mark.png")!
func draw(_ size:Int, _ mark:CGFloat, _ path:String) throws {
    let bitmap = NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:size,pixelsHigh:size,bitsPerSample:8,samplesPerPixel:3,hasAlpha:false,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
    let ctx = NSGraphicsContext(bitmapImageRep:bitmap)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = ctx
    ctx.imageInterpolation = .none
    NSColor(srgbRed:16/255,green:22/255,blue:24/255,alpha:1).setFill()
    let side = CGFloat(size)
    NSBezierPath(rect:NSRect(x:0,y:0,width:side,height:side)).fill()
    let width = mark * cup.size.width / cup.size.height
    cup.draw(in:NSRect(x:(side-width)/2,y:(side-mark)/2,width:width,height:mark))
    NSGraphicsContext.restoreGraphicsState()
    try bitmap.representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:folder+path))
}
try draw(1024,585,"AppIcon.appiconset/AppIcon-512@2x.png")
for suffix in ["","-1","-2"] {
    try draw(2732,300,"Splash.imageset/splash-2732x2732"+suffix+".png")
}
