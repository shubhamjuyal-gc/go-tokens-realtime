#include "input-filter.h"
#include <cassert>

int main() {
  const auto cmd = kCGEventFlagMaskCommand;
  const auto opt = kCGEventFlagMaskAlternate;
  const auto ctrl = kCGEventFlagMaskControl;
  assert(decide(kCGEventKeyDown, kVK_Space, cmd | opt) == Action::release);
  assert(decide(kCGEventKeyUp, kVK_Space, cmd | opt) == Action::block);
  assert(decide(kCGEventKeyDown, kVK_Space, cmd) == Action::block);
  assert(decide(kCGEventKeyDown, kVK_Space, cmd | opt | ctrl) == Action::block);
  assert(decide(kCGEventKeyDown, kVK_ANSI_Q, cmd | ctrl) == Action::pass);
  assert(decide(kCGEventKeyUp, kVK_ANSI_Q, cmd | ctrl) == Action::pass);
  assert(decide(kCGEventKeyDown, kVK_ANSI_A, 0) == Action::block);
  assert(decide(kCGEventLeftMouseDown, 0, 0) == Action::block);
  assert(decide(kCGEventMouseMoved, 0, 0) == Action::block);
  assert(decide(kCGEventScrollWheel, 0, 0) == Action::block);
  assert(decide(kCGEventTapDisabledByTimeout, 0, 0) == Action::release);
}
