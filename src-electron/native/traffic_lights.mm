#include <napi.h>

#import <AppKit/AppKit.h>

#include <cmath>
#include <cstring>

namespace {

constexpr CGFloat kTrafficLightX = 10.0;
constexpr CGFloat kTrafficLightY = 15.0;

NSWindow *WindowFromHandle(const Napi::CallbackInfo &info) {
  if (info.Length() < 1 || !info[0].IsBuffer()) {
    return nil;
  }
  const auto buffer = info[0].As<Napi::Buffer<uint8_t>>();
  if (buffer.Length() < sizeof(void *)) {
    return nil;
  }
  void *raw = nullptr;
  std::memcpy(&raw, buffer.Data(), sizeof(void *));
  if (raw == nullptr) {
    return nil;
  }
  auto *view = (__bridge NSView *)raw;
  return view.window;
}

bool IsRtl(NSWindow *window) {
  return window.windowTitlebarLayoutDirection == NSUserInterfaceLayoutDirectionRightToLeft;
}

CGFloat ButtonOriginX(NSUInteger index, CGFloat pitch, CGFloat buttonWidth, CGFloat hostWidth, bool rtl) {
  if (rtl) {
    return hostWidth - kTrafficLightX - buttonWidth - static_cast<CGFloat>(index) * pitch;
  }
  return kTrafficLightX + static_cast<CGFloat>(index) * pitch;
}

void PlaceButtons(NSWindow *window) {
  if ((window.styleMask & NSWindowStyleMaskFullScreen) != 0) {
    return;
  }
  NSButton *close = [window standardWindowButton:NSWindowCloseButton];
  NSButton *miniaturize = [window standardWindowButton:NSWindowMiniaturizeButton];
  NSButton *zoom = [window standardWindowButton:NSWindowZoomButton];
  if (close == nil || miniaturize == nil || zoom == nil) {
    return;
  }
  NSView *host = close.superview;
  NSView *container = host.superview;
  if (host == nil || container == nil) {
    return;
  }

  const NSRect closeFrame = close.frame;
  const NSRect miniaturizeFrame = miniaturize.frame;
  const CGFloat buttonHeight = closeFrame.size.height;
  const CGFloat buttonWidth = closeFrame.size.width;
  const CGFloat pitch = std::fabs(miniaturizeFrame.origin.x - closeFrame.origin.x);
  if (buttonHeight < 1.0 || buttonWidth < 1.0 || pitch <= 1.0) {
    return;
  }

  const bool rtl = IsRtl(window);
  NSRect containerFrame = container.frame;
  containerFrame.size.height = buttonHeight + 2.0 * kTrafficLightY;
  containerFrame.origin.y = window.frame.size.height - containerFrame.size.height;
  container.frame = containerFrame;

  const CGFloat hostWidth = host.frame.size.width;
  if (rtl && hostWidth + 1.0 < containerFrame.size.width) {
    NSRect hostFrame = host.frame;
    hostFrame.origin.x = containerFrame.size.width - hostWidth;
    host.frame = hostFrame;
  }

  const CGFloat originY = (containerFrame.size.height - buttonHeight) / 2.0;
  NSButton *buttons[3] = {close, miniaturize, zoom};
  for (NSUInteger index = 0; index < 3; index++) {
    [buttons[index] setFrameOrigin:NSMakePoint(
      ButtonOriginX(index, pitch, buttonWidth, hostWidth, rtl),
      originY)];
  }
}

void RunOnMain(void (^action)(void)) {
  if ([NSThread isMainThread]) {
    action();
    return;
  }
  dispatch_sync(dispatch_get_main_queue(), action);
}

Napi::Value Place(const Napi::CallbackInfo &info) {
  NSWindow *window = WindowFromHandle(info);
  if (window != nil) {
    RunOnMain(^{
      PlaceButtons(window);
    });
  }
  return info.Env().Undefined();
}

Napi::Value CaptionSide(const Napi::CallbackInfo &info) {
  NSWindow *window = WindowFromHandle(info);
  __block const char *side = "left";
  if (window != nil) {
    RunOnMain(^{
      if (IsRtl(window)) {
        side = "right";
      }
    });
  }
  return Napi::String::New(info.Env(), side);
}

Napi::Object Init(Napi::Env env, Napi::Object exports) {
  exports.Set("place", Napi::Function::New(env, Place));
  exports.Set("captionSide", Napi::Function::New(env, CaptionSide));
  return exports;
}

}  // namespace

NODE_API_MODULE(traffic_lights, Init)
