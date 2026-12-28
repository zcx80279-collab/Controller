#include "touch_manager.h"
#include "board_config.h"
#include <Wire.h>
#include <math.h>

static const unsigned long TOUCH_DEBOUNCE_MS      = 180;
static const unsigned long TAP_MAX_DURATION_MS    = 240;
static const unsigned long MULTI_TAP_WINDOW_MS    = 260;
static const float         DRAG_THRESHOLD_PX      = 14.0f;
static const float         SWIPE_MIN_DIST_PX      = 55.0f;
static const float         SWIPE_AXIS_RATIO       = 1.4f;
static const unsigned long SWIPE_MAX_DURATION_MS  = 600;
static const unsigned long SWIPE_COOLDOWN_MS      = 250;
static const float         MULTI_TAP_MAX_DIST_PX  = 32.0f;
static const float         CENTER_SWITCH_RADIUS   = 60.0f;
static const int16_t       MOUSE_SENSITIVITY_MULT = 2;

bool TouchManager::begin() {
#if RMC_ENABLE_CST816S_DRIVER
  pinMode(PIN_TOUCH_RST, OUTPUT);
  pinMode(PIN_TOUCH_INT, INPUT_PULLUP);

  // Hardware reset pulse for CST816S
  digitalWrite(PIN_TOUCH_RST, LOW);
  delay(10);
  digitalWrite(PIN_TOUCH_RST, HIGH);
  delay(50);

  Wire.begin(PIN_TOUCH_SDA, PIN_TOUCH_SCL, 400000);
  Wire.beginTransmission(TOUCH_I2C_ADDR);
  uint8_t err = Wire.endTransmission();
  _ready = (err == 0);
  return _ready;
#else
  _ready = false;
  return false;
#endif
}

void TouchManager::setMode(ControllerInputMode mode) {
  _mode = mode;
  _isDragging = false;
  _pendingTapCount = 0;
  _pendingTapsInCenter = false;
  // A finger already down when the mode is forced must not count as a tap
  _timerHoldFired = true;
  _timerDragVertical = false;
}

TouchPoint TouchManager::readCst816s() {
  TouchPoint pt{ false, 0, 0 };
#if RMC_ENABLE_CST816S_DRIVER
  if (!_ready) return pt;

  Wire.beginTransmission(TOUCH_I2C_ADDR);
  Wire.write(0x02); // Finger count + X/Y registers (0x02..0x06)
  if (Wire.endTransmission(false) != 0) {
    return pt;
  }

  uint8_t received = Wire.requestFrom(static_cast<uint8_t>(TOUCH_I2C_ADDR), static_cast<uint8_t>(5));
  if (received < 5) {
    return pt;
  }

  uint8_t fingers = Wire.read();
  uint8_t xh = Wire.read();
  uint8_t xl = Wire.read();
  uint8_t yh = Wire.read();
  uint8_t yl = Wire.read();

  if (fingers > 0) {
    pt.touched = true;
    pt.x = static_cast<int16_t>(((xh & 0x0F) << 8) | xl);
    pt.y = static_cast<int16_t>(((yh & 0x0F) << 8) | yl);
  }
#endif
  return pt;
}

bool TouchManager::isCenterZone(int16_t x, int16_t y) {
  const float dx = static_cast<float>(x - 180);
  const float dy = static_cast<float>(y - 180);
  const float dist = sqrtf(dx * dx + dy * dy);
  return dist <= CENTER_SWITCH_RADIUS;
}

int TouchManager::hitTest(int16_t x, int16_t y, const String& layout) {
  const float dx = static_cast<float>(x - 180);
  const float dy = static_cast<float>(y - 180);
  const float dist = sqrtf(dx * dx + dy * dy);

  if (dist > 180.0f) return -1;
  if (dist <= 56.0f) return 0;
  if (dist < 64.0f || dist > 170.0f) return -1;

  int outerCount = 6;
  if (layout == "RADIAL_4_CENTER") outerCount = 4;
  else if (layout == "RADIAL_8_CENTER") outerCount = 8;

  const float sectorSweep = 360.0f / static_cast<float>(outerCount);
  float clockwiseDeg = (atan2f(dy, dx) * 180.0f / static_cast<float>(M_PI)) + 90.0f;
  if (clockwiseDeg < 0.0f) clockwiseDeg += 360.0f;

  float shifted = fmodf(clockwiseDeg + (sectorSweep / 2.0f), 360.0f);
  int sectorIdx = static_cast<int>(floorf(shifted / sectorSweep));
  int slot = sectorIdx + 1;
  if (slot < 1) slot = 1;
  if (slot > outerCount) slot = outerCount;
  return slot;
}

int TouchManager::hitTestCustomZones(int16_t x, int16_t y, const std::vector<FirmwareButton>& buttons) {
  const float dx = static_cast<float>(x - 180);
  const float dy = static_cast<float>(y - 180);
  if (sqrtf(dx * dx + dy * dy) > 180.0f) return -1;

  // Iterate in reverse so top-most (latest added) zone wins on overlap
  for (int i = static_cast<int>(buttons.size()) - 1; i >= 0; --i) {
    const FirmwareButton& btn = buttons[i];
    if (!btn.enabled || !btn.hasRect) continue;
    if (x >= btn.x && x <= (btn.x + btn.w) && y >= btn.y && y <= (btn.y + btn.h)) {
      return btn.slotIndex;
    }
  }
  return -1;
}

bool TouchManager::pollButtonPress(const String& layout, int& pressedSlotOut) {
  FirmwareDeviceConfig tmp;
  tmp.layout = layout;
  TouchInteractionEvent evt = pollInteraction(tmp);
  if (evt.type == TouchGestureType::MACRO_BUTTON_PRESS && evt.pressedSlot >= 0) {
    pressedSlotOut = evt.pressedSlot;
    return true;
  }
  return false;
}

TouchInteractionEvent TouchManager::pollInteraction(const FirmwareDeviceConfig& config) {
  TouchInteractionEvent evt;
  evt.currentMode = _mode;
  evt.centerTapProgress = _pendingTapsInCenter ? _pendingTapCount : 0;

  TouchPoint pt = readCst816s();
  unsigned long now = millis();

  if (_mode == ControllerInputMode::TIMER_MODE) {
    return pollTimerTouch(pt, now);
  }

  if (pt.touched) {
    if (!_isTouching) {
      // Touch down start (NEVER triggers a macro on down to prevent swipe false-triggers)
      _isTouching = true;
      _isDragging = false;
      _downX = _lastX = pt.x;
      _downY = _lastY = pt.y;
      _downAtMs = now;
    } else {
      const float distFromDown = hypotf(static_cast<float>(pt.x - _downX), static_cast<float>(pt.y - _downY));
      if (!_isDragging && distFromDown > DRAG_THRESHOLD_PX) {
        _isDragging = true;
        // Cancel any pending tap sequence so dragging/swiping NEVER triggers a macro or click
        _pendingTapCount = 0;
        _pendingTapsInCenter = false;
        _lastX = pt.x;
        _lastY = pt.y;
      } else if (_isDragging && _mode == ControllerInputMode::MOUSE_MODE) {
        int16_t rawDx = pt.x - _lastX;
        int16_t rawDy = pt.y - _lastY;
        _lastX = pt.x;
        _lastY = pt.y;

        if (rawDx != 0 || rawDy != 0) {
          evt.type = TouchGestureType::MOUSE_MOVE;
          evt.dx = constrain(rawDx * MOUSE_SENSITIVITY_MULT, -127, 127);
          evt.dy = constrain(rawDy * MOUSE_SENSITIVITY_MULT, -127, 127);
          evt.x = pt.x;
          evt.y = pt.y;
          return evt;
        }
      } else {
        _lastX = pt.x;
        _lastY = pt.y;
      }
    }
    return evt;
  }

  // Finger just lifted (Touch Up)
  if (_isTouching) {
    _isTouching = false;
    const unsigned long duration = now - _downAtMs;
    const int16_t totalDx = _lastX - _downX;
    const int16_t totalDy = _lastY - _downY;
    const float totalMove = hypotf(static_cast<float>(totalDx), static_cast<float>(totalDy));

    // 1. Swipe detection in MACRO_MODE / CALENDAR_MODE (strictly separated from taps)
    if ((_mode == ControllerInputMode::MACRO_MODE || _mode == ControllerInputMode::CALENDAR_MODE) && _isDragging) {
      _isDragging = false;
      const float absDx = fabsf(static_cast<float>(totalDx));
      const float absDy = fabsf(static_cast<float>(totalDy));

      // Vertical swipe: MACRO_MODE -> TIMER_MODE, CALENDAR_MODE (top/bottom edge) -> MACRO_MODE
      if (absDy >= SWIPE_MIN_DIST_PX &&
          absDy > absDx * SWIPE_AXIS_RATIO &&
          duration <= SWIPE_MAX_DURATION_MS) {
        if (_mode == ControllerInputMode::MACRO_MODE) {
          _swipeCooldownUntilMs = now + SWIPE_COOLDOWN_MS;
          _pendingTapCount = 0;
          _pendingTapsInCenter = false;
          _mode = ControllerInputMode::TIMER_MODE;
          evt.type = TouchGestureType::MODE_TOGGLED;
          evt.currentMode = _mode;
          return evt;
        }
        const bool isTopPullDown = (_downY <= 70 && totalDy > 0);
        const bool isBottomPullUp = (_downY >= 290 && totalDy < 0);
        if (isTopPullDown || isBottomPullUp) {
          _swipeCooldownUntilMs = now + SWIPE_COOLDOWN_MS;
          _pendingTapCount = 0;
          _pendingTapsInCenter = false;
          _mode = ControllerInputMode::MACRO_MODE;
          evt.type = TouchGestureType::MODE_TOGGLED;
          evt.currentMode = _mode;
          return evt;
        }
      }
      if (absDx >= SWIPE_MIN_DIST_PX &&
          absDx > absDy * SWIPE_AXIS_RATIO &&
          duration <= SWIPE_MAX_DURATION_MS) {
        _swipeCooldownUntilMs = now + SWIPE_COOLDOWN_MS;
        _pendingTapCount = 0;
        _pendingTapsInCenter = false;
        if (_mode == ControllerInputMode::CALENDAR_MODE) {
          _mode = ControllerInputMode::TIMER_MODE;
          evt.type = TouchGestureType::MODE_TOGGLED;
          evt.currentMode = _mode;
          return evt;
        }
        evt.type = (totalDx < 0)
            ? TouchGestureType::PAGE_SWIPE_NEXT
            : TouchGestureType::PAGE_SWIPE_PREV;
        evt.dx = totalDx;
        evt.dy = totalDy;
        return evt;
      }
      // Non-swipe drag: discard safely without triggering any macro
      return evt;
    }

    // Ignore residual taps immediately after a swipe cooldown
    if (now < _swipeCooldownUntilMs) {
      _isDragging = false;
      return evt;
    }

    if (!_isDragging && duration <= TAP_MAX_DURATION_MS && totalMove <= DRAG_THRESHOLD_PX) {
      const bool inCenter = isCenterZone(_downX, _downY);

      if (_mode == ControllerInputMode::MACRO_MODE) {
        // In CUSTOM_ZONES mode, custom box hit-test takes priority even in the center area
        if (config.layout == "CUSTOM_ZONES") {
          int customSlot = hitTestCustomZones(_downX, _downY, config.buttons);
          if (customSlot >= 1 && (now - _lastTriggerMs) >= TOUCH_DEBOUNCE_MS) {
            _pendingTapCount = 0;
            _pendingTapsInCenter = false;
            _lastTriggerMs = now;
            evt.type = TouchGestureType::MACRO_BUTTON_PRESS;
            evt.pressedSlot = customSlot;
            evt.x = _downX;
            evt.y = _downY;
            return evt;
          }
        } else if (!inCenter) {
          // Outer ring button press in radial Macro Mode
          int slot = hitTest(_downX, _downY, config.layout);
          if (slot >= 1 && (now - _lastTriggerMs) >= TOUCH_DEBOUNCE_MS) {
            _pendingTapCount = 0;
            _pendingTapsInCenter = false;
            _lastTriggerMs = now;
            evt.type = TouchGestureType::MACRO_BUTTON_PRESS;
            evt.pressedSlot = slot;
            evt.x = _downX;
            evt.y = _downY;
            return evt;
          }
        }

        // Empty space (no macro configured) or center: 3-tap switches to Mouse Mode
        if (_pendingTapCount > 0 && _pendingTapsInCenter && (now - _lastTapUpMs) <= MULTI_TAP_WINDOW_MS) {
          _pendingTapCount++;
        } else {
          _pendingTapCount = 1;
          _pendingTapsInCenter = true;
        }
        _lastTapUpMs = now;
        _lastTapX = _downX;
        _lastTapY = _downY;

        if (_pendingTapCount >= 3) {
          _pendingTapCount = 0;
          _pendingTapsInCenter = false;
          _mode = ControllerInputMode::MOUSE_MODE;
          evt.type = TouchGestureType::MODE_TOGGLED;
          evt.currentMode = _mode;
          evt.x = _downX;
          evt.y = _downY;
          return evt;
        }
      } else {
        // MOUSE_MODE short tap: buffer within MULTI_TAP_WINDOW_MS to distinguish 1x, 2x, 3x(center)
        const float distFromPrevTap = hypotf(static_cast<float>(_downX - _lastTapX), static_cast<float>(_downY - _lastTapY));
        if (_pendingTapCount > 0 &&
            (now - _lastTapUpMs) <= MULTI_TAP_WINDOW_MS &&
            distFromPrevTap <= MULTI_TAP_MAX_DIST_PX) {
          _pendingTapCount++;
          _pendingTapsInCenter = _pendingTapsInCenter && inCenter;
        } else {
          _pendingTapCount = 1;
          _pendingTapsInCenter = inCenter;
        }
        _lastTapUpMs = now;
        _lastTapX = _downX;
        _lastTapY = _downY;

        if (_pendingTapCount >= 3 && _pendingTapsInCenter) {
          _pendingTapCount = 0;
          _pendingTapsInCenter = false;
          _mode = ControllerInputMode::MACRO_MODE;
          evt.type = TouchGestureType::MODE_TOGGLED;
          evt.currentMode = _mode;
          evt.x = _downX;
          evt.y = _downY;
          return evt;
        }
      }
    } else {
      _isDragging = false;
    }
    return evt;
  }

  // Check if pending multi-tap window expired while idle
  if (_pendingTapCount > 0 && (now - _lastTapUpMs) > MULTI_TAP_WINDOW_MS) {
    uint8_t resolvedTaps = _pendingTapCount;
    _pendingTapCount = 0;
    _pendingTapsInCenter = false;

    if (_mode == ControllerInputMode::MOUSE_MODE) {
      evt.x = _lastTapX;
      evt.y = _lastTapY;
      if (resolvedTaps == 1) {
        evt.type = TouchGestureType::MOUSE_LEFT_CLICK;
        return evt;
      } else if (resolvedTaps == 2) {
        evt.type = TouchGestureType::MOUSE_RIGHT_CLICK;
        return evt;
      }
    }
  }

  return evt;
}

TouchInteractionEvent TouchManager::pollTimerTouch(const TouchPoint& pt, unsigned long now) {
  constexpr int16_t STEP_PX = 24;  // drag distance per minute
  constexpr unsigned long LONG_PRESS_MS = 800;

  TouchInteractionEvent evt;
  evt.currentMode = _mode;

  if (pt.touched) {
    if (!_isTouching) {
      _isTouching = true;
      _isDragging = false;
      _timerDragVertical = false;
      _timerHoldFired = false;
      _downX = _lastX = pt.x;
      _downY = _lastY = _timerStepY = pt.y;
      _downAtMs = now;
      return evt;
    }
    _lastX = pt.x;
    _lastY = pt.y;
    if (!_isDragging && hypotf(static_cast<float>(pt.x - _downX), static_cast<float>(pt.y - _downY)) > DRAG_THRESHOLD_PX) {
      _isDragging = true;
      _timerDragVertical = abs(pt.y - _downY) >= abs(pt.x - _downX);
    }
    if (_isDragging && _timerDragVertical) {
      const bool isEdgeSwipeCandidate = (_downY <= 70) || (_downY >= 290);
      if (!isEdgeSwipeCandidate) {
        const int steps = (_timerStepY - pt.y) / STEP_PX;
        if (steps != 0) {
          _timerStepY -= steps * STEP_PX;
          evt.type = TouchGestureType::TIMER_ADJUST;
          evt.dy = steps;
        }
      }
    } else if (!_isDragging && !_timerHoldFired && now - _downAtMs >= LONG_PRESS_MS) {
      _timerHoldFired = true;
      evt.type = TouchGestureType::TIMER_RESET;
    }
    return evt;
  }

  if (!_isTouching) return evt;
  _isTouching = false;

  if (_isDragging) {
    _isDragging = false;
    const int16_t totalDy = _lastY - _downY;
    const bool isTopPullDown = (_downY <= 70 && totalDy >= SWIPE_MIN_DIST_PX);
    const bool isBottomPullUp = (_downY >= 290 && -totalDy >= SWIPE_MIN_DIST_PX);
    if (_timerDragVertical && (isTopPullDown || isBottomPullUp)) {
      // Top-down or bottom-up edge swipe returns to MACRO_MODE
      _swipeCooldownUntilMs = now + SWIPE_COOLDOWN_MS;
      _mode = ControllerInputMode::MACRO_MODE;
      evt.type = TouchGestureType::MODE_TOGGLED;
      evt.currentMode = _mode;
    } else if (!_timerDragVertical && abs(_lastX - _downX) >= SWIPE_MIN_DIST_PX) {
      // Horizontal swipe switches between TIMER_MODE and CALENDAR_MODE
      _swipeCooldownUntilMs = now + SWIPE_COOLDOWN_MS;
      _mode = ControllerInputMode::CALENDAR_MODE;
      evt.type = TouchGestureType::MODE_TOGGLED;
      evt.currentMode = _mode;
    }
  } else if (!_timerHoldFired && now >= _swipeCooldownUntilMs) {
    evt.type = TouchGestureType::TIMER_TAP;
  }
  return evt;
}
