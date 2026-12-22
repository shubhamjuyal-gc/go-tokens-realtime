import AppKit
import Foundation

let output=CommandLine.arguments[1]
func render(size:Int, tray:Bool, path:String) {
  let image=NSImage(size:NSSize(width:size,height:size))
  image.lockFocus()
  let scale=CGFloat(size)/1024
  let context=NSGraphicsContext.current!.cgContext
  context.scaleBy(x:scale,y:scale)
  if !tray {
    let rect=NSRect(x:24,y:24,width:976,height:976)
    NSColor(calibratedRed:0.075,green:0.075,blue:0.1,alpha:1).setFill()
    NSBezierPath(roundedRect:rect,xRadius:220,yRadius:220).fill()
    let glow=NSGradient(starting:NSColor(calibratedRed:0.24,green:0.19,blue:0.34,alpha:1),ending:NSColor(calibratedRed:0.08,green:0.08,blue:0.11,alpha:1))!
    glow.draw(in:NSBezierPath(roundedRect:rect,xRadius:220,yRadius:220),angle:-45)
  }
  (tray ? NSColor.black : NSColor(calibratedRed:0.78,green:0.70,blue:0.98,alpha:1)).setStroke()
  let circle=NSBezierPath(ovalIn:NSRect(x:257,y:257,width:510,height:510));circle.lineWidth=tray ? 66 : 29;circle.stroke()
  context.saveGState();context.translateBy(x:512,y:512);context.rotate(by:CGFloat.pi/5)
  let ellipse=NSBezierPath(ovalIn:NSRect(x:-375,y:-145,width:750,height:290));ellipse.lineWidth=tray ? 55 : 24;ellipse.stroke();context.restoreGState()
  (tray ? NSColor.black : NSColor(calibratedRed:0.91,green:0.85,blue:1,alpha:1)).setFill()
  NSBezierPath(ovalIn:NSRect(x:718,y:664,width:105,height:105)).fill()
  image.unlockFocus()
  let rep=NSBitmapImageRep(data:image.tiffRepresentation!)!
  try! rep.representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:path))
}
render(size:1024,tray:false,path:output+"/icon.png")
render(size:36,tray:true,path:output+"/tray.png")
