#include "input-filter.h"
#include <node_api.h>

static CFMachPortRef tap = nullptr;
static CFRunLoopSourceRef source = nullptr;

static void stop(void*) {
  if (!tap) return;
  CGEventTapEnable(tap, false);
  CFMachPortInvalidate(tap);
  if (source) {
    CFRunLoopRemoveSource(CFRunLoopGetMain(), source, kCFRunLoopCommonModes);
    CFRelease(source);
    source = nullptr;
  }
  CFRelease(tap);
  tap = nullptr;
}

static CGEventRef filter(CGEventTapProxy, CGEventType type, CGEventRef event, void*) {
  const bool keyboard = type == kCGEventKeyDown || type == kCGEventKeyUp;
  const auto key = keyboard ? CGEventGetIntegerValueField(event, kCGKeyboardEventKeycode) : 0;
  const auto action = decide(type, key, keyboard ? CGEventGetFlags(event) : 0);
  if (action == Action::release && tap) CGEventTapEnable(tap, false);
  return action == Action::pass ? event : nullptr;
}

static napi_value active(napi_env env, napi_callback_info) {
  napi_value result;
  napi_get_boolean(env, tap && CGEventTapIsEnabled(tap), &result);
  return result;
}

static napi_value start(napi_env env, napi_callback_info info) {
  stop(nullptr);
  tap = CGEventTapCreate(kCGSessionEventTap, kCGHeadInsertEventTap, kCGEventTapOptionDefault,
                         kCGEventMaskForAllEvents, filter, nullptr);
  if (tap) {
    source = CFMachPortCreateRunLoopSource(nullptr, tap, 0);
    if (source) {
      CFRunLoopAddSource(CFRunLoopGetMain(), source, kCFRunLoopCommonModes);
      CGEventTapEnable(tap, true);
    } else {
      stop(nullptr);
    }
  }
  return active(env, info);
}

static napi_value release(napi_env env, napi_callback_info info) {
  stop(nullptr);
  return active(env, info);
}

NAPI_MODULE_INIT() {
  const napi_property_descriptor methods[] = {
    {"start", nullptr, start, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"stop", nullptr, release, nullptr, nullptr, nullptr, napi_default, nullptr},
    {"active", nullptr, active, nullptr, nullptr, nullptr, napi_default, nullptr},
  };
  napi_define_properties(env, exports, 3, methods);
  napi_add_env_cleanup_hook(env, stop, nullptr);
  return exports;
}
