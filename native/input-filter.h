#pragma once
#include <ApplicationServices/ApplicationServices.h>
#include <Carbon/Carbon.h>

enum class Action { block, pass, release };

inline Action decide(CGEventType type, CGKeyCode key, CGEventFlags flags) {
  if (type == kCGEventTapDisabledByTimeout || type == kCGEventTapDisabledByUserInput)
    return Action::release;
  constexpr auto modifiers = kCGEventFlagMaskCommand | kCGEventFlagMaskAlternate |
                             kCGEventFlagMaskShift | kCGEventFlagMaskControl;
  const auto chord = flags & modifiers;
  if (type == kCGEventKeyDown && key == kVK_Space &&
      chord == (kCGEventFlagMaskCommand | kCGEventFlagMaskAlternate))
    return Action::release;
  if ((type == kCGEventKeyDown || type == kCGEventKeyUp) && key == kVK_ANSI_Q &&
      chord == (kCGEventFlagMaskCommand | kCGEventFlagMaskControl))
    return Action::pass;
  // Let macOS track modifier transitions and handle system-defined hardware keys.
  if (type == kCGEventFlagsChanged || type == NX_SYSDEFINED) return Action::pass;
  return Action::block;
}
